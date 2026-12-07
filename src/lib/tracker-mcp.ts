/**
 * Thin MCP client for the Yandex Tracker MCP server (no SDK).
 *
 * Transport: Streamable HTTP, POST to TRACKER_MCP_URL. The server does not use
 * sessions, so a plain JSON-RPC request per call is enough. Responses arrive as
 * `text/event-stream`, see extractMcpData().
 *
 * Docs: https://yandex.ru/support/tracker/ru/user/mcp-server
 */

const TRACKER_MCP_URL = process.env.TRACKER_MCP_URL || 'https://mcp.tracker.yandex.net/mcp';
const MCP_ACCEPT = 'application/json, text/event-stream';
const DEFAULT_TIMEOUT_MS = 90_000;

export type TTrackerMcpHeaders = Record<string, string>;

export type TToolSchema = {
  name: string;
  description: string;
  inputSchema: unknown;
};

type TJsonRpcResult = {
  tools?: TToolSchema[];
  content?: Array<{ type?: string; text?: string }>;
  isError?: boolean;
};

type TJsonRpcResponse = {
  jsonrpc?: string;
  id?: number | string;
  result?: TJsonRpcResult;
  error?: { code?: number; message?: string; data?: unknown };
};

/**
 * Allowlist of Tracker MCP tools given to the model. The full catalog is ~70
 * tools (~80 KB of schemas) which would eat the model context, so we expose
 * only the issue/worklog/comment/reference subset the assistant needs.
 */
export const ALLOWED_TOOLS: readonly string[] = [
  'search_issues',
  'get_issue',
  'create_issue',
  'update_issue',
  'transition_issue',
  'add_comment',
  'list_comments',
  'list_issue_worklogs',
  'create_worklog',
  'update_worklog',
  'delete_worklog',
  'list_queues',
  'find_user',
  'get_current_user',
  'find_fields',
  'list_field_values',
  'list_transitions',
];

const allowedToolsSet = new Set<string>(ALLOWED_TOOLS);

/**
 * Tools that change Tracker data. After a successful call the client
 * invalidates the RTK Query 'Track' tags so the timesheet calendar
 * refetches without a page reload.
 */
export const MUTATING_TOOLS: readonly string[] = [
  'create_issue',
  'update_issue',
  'transition_issue',
  'add_comment',
  'create_worklog',
  'update_worklog',
  'delete_worklog',
];

const mutatingToolsSet = new Set<string>(MUTATING_TOOLS);

export function isMutatingTool(name: string): boolean {
  return mutatingToolsSet.has(name);
}

let toolsCache: { at: number; tools: TToolSchema[] } | null = null;
const TOOLS_CACHE_TTL_MS = 60 * 60 * 1000;

/**
 * Extracts the JSON-RPC payload from an MCP response body. The server answers
 * with SSE (`event: message\ndata: {...}`), but tolerate plain JSON too.
 * Returns the parsed `data` payload or null when nothing parseable is found.
 */
export function extractMcpData(raw: string): TJsonRpcResponse | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  const dataLines = trimmed
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim());
  // The JSON payload may span several data: lines, join them (SSE spec).
  if (dataLines.length === 0) return null;
  try {
    return JSON.parse(dataLines.join('\n'));
  } catch {
    return null;
  }
}

type TAbortSignal = RequestInit['signal'];

function withTimeout(signal: TAbortSignal, timeoutMs: number): TAbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeoutSignal]);
  return signal;
}

async function mcpRpc(
  method: string,
  params: Record<string, unknown>,
  headers: TTrackerMcpHeaders,
  signal?: TAbortSignal,
): Promise<TJsonRpcResult> {
  const res = await fetch(TRACKER_MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: MCP_ACCEPT,
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    signal: withTimeout(signal, DEFAULT_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Tracker MCP ${res.status}: ${text.slice(0, 300)}`);
  }
  const payload = extractMcpData(text);
  if (!payload) {
    throw new Error('Tracker MCP: empty or unparsable response');
  }
  if (payload.error) {
    const message = typeof payload.error.message === 'string' ? payload.error.message : JSON.stringify(payload.error);
    throw new Error(`Tracker MCP error: ${message}`);
  }
  return payload.result ?? {};
}

/**
 * Lists the tools the Tracker MCP server exposes. The catalog does not depend
 * on the caller token, so it is cached in process memory for an hour.
 */
export async function fetchTrackerTools(signal?: TAbortSignal): Promise<TToolSchema[]> {
  if (toolsCache && Date.now() - toolsCache.at < TOOLS_CACHE_TTL_MS) {
    return toolsCache.tools;
  }
  const result = await mcpRpc('tools/list', {}, {}, signal);
  const tools = Array.isArray(result.tools) ? result.tools : [];
  toolsCache = { at: Date.now(), tools };
  return tools;
}

export function getAllowedToolSchemas(tools: TToolSchema[]): TToolSchema[] {
  return tools.filter((tool) => allowedToolsSet.has(tool.name));
}

export type TTrackerToolCallResult = {
  text: string;
  isError: boolean;
};

/** Calls one Tracker MCP tool and flattens the textual content of the answer. */
export async function callTrackerTool(
  name: string,
  args: Record<string, unknown>,
  headers: TTrackerMcpHeaders,
  signal?: TAbortSignal,
): Promise<TTrackerToolCallResult> {
  const result = await mcpRpc('tools/call', { name, arguments: args }, headers, signal);
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((item) => {
      if (item?.type === 'text' && typeof item.text === 'string') return item.text;
      try {
        return JSON.stringify(item);
      } catch {
        return String(item);
      }
    })
    .join('\n');
  return { text, isError: Boolean(result.isError) };
}

/** Resets the in-process tools cache (used by tests). */
export function resetTrackerToolsCache(): void {
  toolsCache = null;
}
