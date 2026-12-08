import type { NextApiRequest, NextApiResponse } from 'next';
import * as cookie from 'cookie';
import { buildAssistantSystemPrompt } from 'lib/assistant-prompt';
import {
  applyToolCallFragments,
  parseToolCallArgs,
  splitSseData,
  toolCallsFromAccumulator,
  truncateText,
  TToolCallAccumulated,
  TToolCallFragmentAcc,
} from 'lib/assistant-stream';
import {
  callTrackerTool,
  fetchTrackerTools,
  getAllowedToolSchemas,
  isMutatingTool,
  TTrackerMcpHeaders,
} from 'lib/tracker-mcp';
import { searchWorklogs, validateWorklogSearchArgs } from 'lib/tracker-worklog-search';
import { formatAssistantScreenContext, sanitizeAssistantScreenContext } from 'lib/assistant-screen-context';
import { validateUserTopic } from 'lib/assistant-topic-guard';
import { composeAbortSignals } from 'shared/lib/abort';

// Guard against hallucinated mutations: the user asks for a change and the
// model asserts success without any mutating tool call in the exchange.
const MUTATION_INTENT_RE = /(созда|запиш|удал|измен|перевед|добав|закр|откр|верн|назнач|простав|переимен)/i;
const MUTATION_CLAIM_RE = /(готово|выполнено|созда[нл]|записал|списан[оа]|удалил|удал[её]н|перев[её]л|id записи)/i;

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
};

const SEARCH_WORKLOGS_TOOL = {
  type: 'function',
  function: {
    name: 'search_worklogs',
    description:
      'Search time-tracking records across the organization by the DATE the time was spent (worklog start date), optionally filtered by author. This is the cheap way to answer "how much time was logged during a period": one call instead of paging per-issue histories. Returns issue key, start date, ISO-8601 duration, author display name and comment.',
    parameters: {
      type: 'object',
      properties: {
        startFrom: { type: 'string', description: 'Inclusive lower bound of the spent date, YYYY-MM-DD.' },
        startTo: { type: 'string', description: 'Inclusive upper bound of the spent date, YYYY-MM-DD.' },
        author: {
          type: 'string',
          description:
            'Author filter. Pass the literal string "me" for the user themself (recommended — the server knows their uid). For other people pass their login from find_user. Never pass numeric ids or uids from other tool responses — they are rejected. Omit for the whole organization.',
        },
      },
      required: ['startFrom', 'startTo'],
      additionalProperties: false,
    },
  },
};

const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_DEFAULT_MODEL || 'default-chat';

const MAX_ITERATIONS = 8;
const MAX_TOOL_RESULT_CHARS_FOR_MODEL = 8000;
const MAX_TOOL_RESULT_CHARS_FOR_UI = 700;
const MAX_HISTORY_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 12000;
const MAX_OUTPUT_TOKENS = 8192;
const OPENAI_TURN_TIMEOUT_MS = 150_000;
// qwen3 reasoning burns minutes before the first visible token; the chat
// assistant is faster and just as tool-capable with thinking disabled.
const ENABLE_THINKING = process.env.OPENAI_ENABLE_THINKING === 'true';

type TIncomingMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const isChatMessage = (m: unknown): m is TIncomingMessage => {
  if (typeof m !== 'object' || m === null) return false;
  const candidate = m as Partial<TIncomingMessage>;
  return (candidate.role === 'user' || candidate.role === 'assistant') && typeof candidate.content === 'string';
};

type TApiMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
};

type TStreamedAssistantTurn = {
  content: string;
  toolCalls: TToolCallAccumulated[];
  finishReason: string | null;
};

function sanitizeHistory(messages: unknown): TIncomingMessage[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(isChatMessage)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
    .slice(-MAX_HISTORY_MESSAGES);
}

function buildMcpHeaders(token: string, orgId: unknown, isCloud: unknown): TTrackerMcpHeaders {
  const headers: TTrackerMcpHeaders = { Authorization: `OAuth ${token}` };
  if (typeof orgId === 'string' && orgId) {
    headers[isCloud ? 'X-Cloud-Org-ID' : 'X-Org-ID'] = orgId;
  }
  return headers;
}

async function getCurrentUser(
  mcpHeaders: TTrackerMcpHeaders,
): Promise<{ login?: string; display?: string; uid?: string }> {
  try {
    const res = await fetch('https://api.tracker.yandex.net/v3/myself', { headers: mcpHeaders });
    if (!res.ok) return {};
    const data = (await res.json()) as { login?: string; display?: string; uid?: number | string };
    return {
      login: data?.login,
      display: data?.display,
      uid: data?.uid === undefined || data?.uid === null ? undefined : String(data.uid),
    };
  } catch {
    return {};
  }
}

/**
 * Current date, weekday and Monday–Sunday bounds in Europe/Moscow so the
 * model never computes "this week" (or "today") by itself — it kept
 * answering that the week started today.
 */
function buildMoscowDateContext(): { today: string; weekday: string; weekStart: string; weekEnd: string } {
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const weekday = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', weekday: 'long' }).format(now);
  const [year, month, day] = today.split('-').map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { today, weekday, weekStart: fmt(monday), weekEnd: fmt(sunday) };
}

type TChatDelta = {
  content?: string;
  reasoning?: string;
  tool_calls?: Array<{
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }>;
};

type TChatSseChunk = {
  choices?: Array<{
    finish_reason?: string | null;
    delta?: TChatDelta;
  }>;
};

/**
 * Runs one OpenAI-compatible streaming completion, forwarding content/reasoning deltas
 * to the client as they arrive and collecting tool_call fragments.
 */
async function streamChatTurn(
  apiMessages: TApiMessage[],
  tools: unknown[],
  mcpHeaders: TTrackerMcpHeaders,
  send: (event: Record<string, unknown>) => void,
  signal: AbortSignal,
  toolChoice: 'auto' | 'required' = 'auto',
): Promise<TStreamedAssistantTurn> {
  const timeoutSignal = AbortSignal.timeout(OPENAI_TURN_TIMEOUT_MS);
  const res = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages: apiMessages,
      stream: true,
      max_tokens: MAX_OUTPUT_TOKENS,
      chat_template_kwargs: { enable_thinking: ENABLE_THINKING },
      ...(tools.length > 0 ? { tools, tool_choice: toolChoice } : {}),
    }),
    signal: composeAbortSignals([signal, timeoutSignal]),
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(`Chat API ${res.status}: ${body.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finishReason: string | null = null;
  const toolCallsAcc: TToolCallFragmentAcc = new Map();

  const flushBuffer = () => {
    const { payloads, rest } = splitSseData(buffer);
    buffer = rest;
    for (const payload of payloads) {
      let parsed: TChatSseChunk;
      try {
        parsed = JSON.parse(payload);
      } catch {
        continue;
      }
      const choice = parsed?.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice.delta ?? {};
      if (typeof delta.reasoning === 'string' && delta.reasoning) {
        send({ type: 'reasoning', text: delta.reasoning });
      }
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        send({ type: 'content', text: delta.content });
      }
      if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
        applyToolCallFragments(toolCallsAcc, delta.tool_calls);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    flushBuffer();
  }
  buffer += decoder.decode();
  flushBuffer();

  // Mirror the assistant turn into the conversation with org headers available
  // to tools executed later (unused here, kept for signature symmetry).
  void mcpHeaders;
  return { content, toolCalls: toolCallsFromAccumulator(toolCallsAcc), finishReason };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  // Client-disconnect tracking must be in place before the first await:
  // a close during auth/topic-guard/tool-catalog fetches must abort the
  // exchange instead of running the whole agent loop for nobody.
  const abortController = new AbortController();
  let closed = false;
  req.on('close', () => {
    closed = true;
    abortController.abort();
  });

  if (!OPENAI_API_KEY) {
    return res.status(500).json({ error: 'AI service not configured' });
  }

  const cookies = req.headers.cookie ? cookie.parse(req.headers.cookie) : {};
  const accessToken = cookies['access_token'];
  if (!accessToken) {
    return res.status(401).json({ error: 'No access_token provided' });
  }

  const { messages, orgId, isCloud, screenContext } = req.body ?? {};
  const history = sanitizeHistory(messages);
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  if (!lastUser) {
    return res.status(400).json({ error: 'No user message' });
  }

  const mcpHeaders = buildMcpHeaders(accessToken, orgId, isCloud);

  const myself = await getCurrentUser(mcpHeaders);
  if (!myself.login) {
    return res.status(401).json({ error: 'Invalid or expired access_token' });
  }

  // Topic guard: the chat only covers timesheets and Yandex Tracker. The
  // fast classifier (d3, ~150-1300 ms) refuses off-topic messages and
  // prompt-injection attempts before the main model runs. It returns null
  // on any failure (endpoint down, timeout, unexpected body) — fail-open.
  const topicVerdict = await validateUserTopic(history);
  if (closed) return;
  if (topicVerdict && topicVerdict !== 'ok') {
    res.writeHead(200, SSE_HEADERS);
    res.write(`data: ${JSON.stringify({ type: 'blocked', verdict: topicVerdict })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
    return;
  }

  let tools: unknown[];
  try {
    tools = [
      ...getAllowedToolSchemas(await fetchTrackerTools()).map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      })),
      SEARCH_WORKLOGS_TOOL,
    ];
  } catch (e) {
    if (closed) return;
    return res.status(502).json({ error: `Tracker MCP tools unavailable: ${e instanceof Error ? e.message : e}` });
  }

  if (closed) return;
  res.writeHead(200, SSE_HEADERS);
  const send = (event: Record<string, unknown>) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  let systemPrompt = buildAssistantSystemPrompt({
    ...buildMoscowDateContext(),
    userName: myself.display,
    userLogin: myself.login,
  });

  // Snapshot of what the user currently sees (tab, period, selected user,
  // board issues, worklogs) — built client-side, validated server-side.
  const sanitizedScreenContext = sanitizeAssistantScreenContext(screenContext);
  if (sanitizedScreenContext) {
    systemPrompt += `\n\n${formatAssistantScreenContext(sanitizedScreenContext)}`;
  }

  const apiMessages: TApiMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ];

  try {
    let lastTurnHadToolCalls = false;
    let mutatingToolCalls = 0;
    let hallucinationNudges = 0;
    let nextToolChoice: 'auto' | 'required' = 'auto';
    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
      if (closed) return;
      const turn = await streamChatTurn(apiMessages, tools, mcpHeaders, send, abortController.signal, nextToolChoice);
      nextToolChoice = 'auto';
      lastTurnHadToolCalls = turn.toolCalls.length > 0;
      mutatingToolCalls += turn.toolCalls.filter((tc) => isMutatingTool(tc.name)).length;

      if (!lastTurnHadToolCalls) {
        // The model sometimes claims a mutation succeeded ("Готово, id
        // записи: 1530552") without calling any tool, pattern-matching
        // similar exchanges in the resent history (observed live: the
        // claimed worklog id did not exist in Tracker, and a claimed
        // created issue key belonged to someone else's issue). When the
        // user asked for a change and the assistant asserts success with
        // zero mutating tool calls in this exchange, force real tool calls.
        if (
          hallucinationNudges < 2 &&
          mutatingToolCalls === 0 &&
          MUTATION_INTENT_RE.test(lastUser.content) &&
          MUTATION_CLAIM_RE.test(turn.content)
        ) {
          hallucinationNudges += 1;
          send({ type: 'reset_content' });
          apiMessages.push({
            role: 'system',
            content:
              'Ты сообщил об успешном выполнении действия, но не вызывал ни одного инструмента в этом обмене. Похожие записи в истории диалога не являются доказательством действия. Вызови нужный инструмент сейчас (create_worklog, update_worklog, delete_worklog, create_issue, update_issue, transition_issue, add_comment — по смыслу запроса) и только после его результата подтверждай выполнение. Если действие невозможно, прямо скажи об этом.',
          });
          // A text-only retry pattern-matches the history and hallucinates
          // again, so the next model turn is forced to emit a tool call.
          nextToolChoice = 'required';
          continue;
        }
        break;
      }

      apiMessages.push({
        role: 'assistant',
        content: turn.content || null,
        tool_calls: turn.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.argsString },
        })),
      });

      for (const toolCall of turn.toolCalls) {
        if (closed) return;
        send({ type: 'tool_call', id: toolCall.id, name: toolCall.name, args: toolCall.argsString });
        let resultText: string;
        let isError = false;
        try {
          const args = parseToolCallArgs(toolCall.argsString);
          if (toolCall.name === 'search_worklogs') {
            const worklogResult = await searchWorklogs(
              validateWorklogSearchArgs(args),
              mcpHeaders,
              abortController.signal,
              { login: myself.login, uid: myself.uid },
            );
            resultText = JSON.stringify(worklogResult);
          } else {
            const result = await callTrackerTool(toolCall.name, args, mcpHeaders, abortController.signal);
            resultText = result.text || '(empty result)';
            isError = result.isError;
          }
        } catch (e) {
          resultText = `Tool call failed: ${e instanceof Error ? e.message : String(e)}`;
          isError = true;
        }
        send({
          type: 'tool_result',
          id: toolCall.id,
          name: toolCall.name,
          result: truncateText(resultText, MAX_TOOL_RESULT_CHARS_FOR_UI),
          isError,
        });
        apiMessages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: truncateText(resultText, MAX_TOOL_RESULT_CHARS_FOR_MODEL),
        });
      }
    }
    if (lastTurnHadToolCalls && !closed) {
      // Iteration budget exhausted mid-work: force a text answer from what we have.
      apiMessages.push({
        role: 'system',
        content:
          'Лимит вызовов инструментов исчерпан. Кратко ответь пользователю текстом на основе уже полученных данных.',
      });
      await streamChatTurn(apiMessages, [], mcpHeaders, send, abortController.signal);
    }
    send({ type: 'done' });
  } catch (e) {
    if (!closed && !abortController.signal.aborted) {
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}
