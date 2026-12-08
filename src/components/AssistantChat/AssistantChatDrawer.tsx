import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useMemo, useRef, useState, useEffect } from 'react';
import { Alert, Avatar, Button, Collapse, Drawer, Input, Popconfirm, Space, Spin, Tag, Typography, theme } from 'antd';
import { ClearOutlined, SendOutlined, StopOutlined, ToolOutlined } from '@ant-design/icons';
import clsx from 'clsx';
import { AIIcon } from 'components/Icons/AI';
import { useMessage } from 'entities/locale/lib/hooks';
import { yandexTrackApi } from 'entities/track/yandex/model/yandex-api';
import { isMutatingTool } from 'lib/tracker-mcp';
import { TAssistantScreenContext } from 'lib/assistant-screen-context';
import {
  HINT_MIN_MESSAGES,
  loadHintedAtCount,
  resetHintedAtCount,
  saveHintedAtCount,
  shouldShowCleanupHint,
} from './cleanup-hint';
import { useAppDispatch } from 'shared/lib/hooks';

import styles from './AssistantChat.module.scss';

const HISTORY_STORAGE_KEY = 'timesheeter.assistant.chat.history';
const MAX_STORED_MESSAGES = 50;
const AVATAR_SRC = '/assistant-avatar.png';

export interface IAssistantChatDrawerProps {
  open: boolean;
  onClose: () => void;
  orgId?: string;
  isCloud?: boolean;
  /** Snapshot of what the user currently sees on screen; sent with every request. */
  screenContext?: TAssistantScreenContext | null;
}

type TToolCallUi = {
  id: string;
  name: string;
  args: string;
  result?: string;
  isError?: boolean;
  running: boolean;
};

type TChatUiMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  tools?: TToolCallUi[];
  error?: string;
};

type TSseEvent = {
  type: 'content' | 'reasoning' | 'tool_call' | 'tool_result' | 'reset_content' | 'done' | 'error' | 'blocked';
  text?: string;
  id?: string;
  name?: string;
  args?: string;
  result?: string;
  isError?: boolean;
  message?: string;
  verdict?: string;
};

const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function loadHistory(): TChatUiMessage[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is TChatUiMessage =>
          typeof m === 'object' &&
          m !== null &&
          ((m as TChatUiMessage).role === 'user' || (m as TChatUiMessage).role === 'assistant') &&
          typeof (m as TChatUiMessage).content === 'string',
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function saveHistory(messages: TChatUiMessage[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Ignore quota errors: chat history is best-effort.
  }
}

export function AssistantChatDrawer({ open, onClose, orgId, isCloud, screenContext }: IAssistantChatDrawerProps) {
  const message = useMessage();
  const dispatch = useAppDispatch();
  const { token } = theme.useToken();
  const [messages, setMessages] = useState<TChatUiMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Synchronous mirror of `messages`. Streaming mutations go through
  // applyMessages, which updates the ref before the state — the final
  // saveHistory in the exchange's finally block must see the full exchange
  // even when the drawer was unmounted mid-stream (destroyOnClose), where
  // React drops setState calls and their updaters.
  const messagesRef = useRef<TChatUiMessage[]>([]);
  const applyMessages = (updater: (prev: TChatUiMessage[]) => TChatUiMessage[]) => {
    const next = updater(messagesRef.current);
    messagesRef.current = next;
    setMessages(next);
  };
  // Cleanup reminder: the whole history is resent to the model, so remind
  // the user to start a fresh topic once it grows (HINT_MIN_MESSAGES), and
  // again every HINT_REPEAT_EVERY messages after a dismissal. The count
  // survives drawer remounts (destroyOnClose) via localStorage.
  const [hintedAtCount, setHintedAtCount] = useState(() => loadHintedAtCount());
  const showCleanupHint = shouldShowCleanupHint(messages.length, hintedAtCount);
  // Always send the latest screen snapshot: the parent re-renders on every
  // filter/tab/data change and the ref keeps the freshest value by send time.
  const screenContextRef = useRef<TAssistantScreenContext | null | undefined>(screenContext);
  useEffect(() => {
    screenContextRef.current = screenContext;
  }, [screenContext]);

  if (open && !historyLoaded) {
    setHistoryLoaded(true);
    const loaded = loadHistory();
    messagesRef.current = loaded;
    setMessages(loaded);
  }

  const patchAssistantMessage = (id: string, patch: Partial<TChatUiMessage>) => {
    applyMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const appendAssistantContent = (id: string, kind: 'content' | 'reasoning', text: string) => {
    applyMessages((prev) =>
      prev.map((m) =>
        m.id === id
          ? {
              ...m,
              ...(kind === 'content' ? { content: m.content + text } : { reasoning: (m.reasoning ?? '') + text }),
            }
          : m,
      ),
    );
  };

  const upsertToolCall = (
    messageId: string,
    toolCall: { id: string; name: string; args?: string; result?: string; isError?: boolean; running: boolean },
  ) => {
    applyMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const tools = m.tools ?? [];
        // tool_call events always append. The model may reuse the same tool
        // call id (identical repeated calls), so tool_result events are
        // matched to the first call still running, falling back to id match.
        // A matched card keeps its own name/args — the patch only carries
        // result fields (a fallback-matched result belongs to another call).
        let idx = -1;
        if (toolCall.result !== undefined) {
          idx = tools.findIndex((t) => t.id === toolCall.id && t.running);
          if (idx < 0) idx = tools.findIndex((t) => t.running);
          if (idx < 0) idx = tools.findIndex((t) => t.id === toolCall.id);
        }
        const patchResult = {
          running: toolCall.running,
          ...(toolCall.result !== undefined && { result: toolCall.result }),
          ...(toolCall.isError !== undefined && { isError: toolCall.isError }),
        };
        const nextTools =
          idx >= 0
            ? tools.map((t, i) => (i === idx ? { ...t, ...patchResult } : t))
            : [
                ...tools,
                {
                  id: toolCall.id || createId(),
                  name: toolCall.name,
                  args: toolCall.args ?? '',
                  ...patchResult,
                },
              ];
        return { ...m, tools: nextTools };
      }),
    );
  };

  const scrollToBottom = () => {
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' }));
  };

  const handleSend = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isLoading) return;
    let hadSuccessfulMutation = false;

    setInputValue('');
    const userMessage: TChatUiMessage = { id: createId(), role: 'user', content: text };
    const assistantId = createId();
    const assistantMessage: TChatUiMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      reasoning: '',
      tools: [],
    };

    const historyForApi = [...messages, userMessage]
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content.trim().length > 0))
      .map((m) => ({ role: m.role, content: m.content }));

    applyMessages((prev) => [...prev, userMessage, assistantMessage]);
    setIsLoading(true);
    scrollToBottom();

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForApi,
          orgId,
          isCloud,
          screenContext: screenContextRef.current ?? undefined,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          let event: TSseEvent;
          try {
            event = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          if (event.type === 'content' && event.text) {
            appendAssistantContent(assistantId, 'content', event.text);
            scrollToBottom();
          } else if (event.type === 'reasoning' && event.text) {
            appendAssistantContent(assistantId, 'reasoning', event.text);
          } else if (event.type === 'tool_call') {
            upsertToolCall(assistantId, {
              id: event.id ?? createId(),
              name: event.name ?? '',
              args: event.args ?? '',
              running: true,
            });
            scrollToBottom();
          } else if (event.type === 'tool_result') {
            if (!event.isError && isMutatingTool(event.name ?? '')) {
              hadSuccessfulMutation = true;
            }
            upsertToolCall(assistantId, {
              id: event.id ?? '',
              name: event.name ?? '',
              args: '',
              result: event.result ?? '',
              isError: event.isError,
              running: false,
            });
            scrollToBottom();
          } else if (event.type === 'reset_content') {
            // The route detected a hallucinated mutation claim and is
            // retrying with a forced tool call — drop the streamed text.
            patchAssistantMessage(assistantId, { content: '' });
          } else if (event.type === 'blocked') {
            // Off-topic or injection: the d3 topic guard refused the message
            // before the main model ran — localized refusal as the reply.
            patchAssistantMessage(assistantId, { content: message('assistant.blocked') });
            scrollToBottom();
          } else if (event.type === 'error') {
            patchAssistantMessage(assistantId, { error: event.message ?? 'Unknown error' });
          }
          // 'done' ends the stream naturally when the reader finishes.
        }
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        patchAssistantMessage(assistantId, { error: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      abortRef.current = null;
      setIsLoading(false);
      // Mutating calls (worklogs, issues, transitions, comments) change what
      // the timesheet calendar shows. Tracker's worklog _search index lags
      // ~2.5 s behind mutations (measured live), so invalidate with a delay
      // after the exchange finishes — an immediate refetch returns stale
      // data and RTK Query would cache it.
      if (hadSuccessfulMutation) {
        window.setTimeout(() => dispatch(yandexTrackApi.util.invalidateTags(['Track', 'Issue'])), 3000);
      }
      // Finalize from the ref (not inside a setMessages updater): if the
      // drawer was unmounted mid-stream, React drops the state update and
      // its updater — the exchange would be lost from history entirely.
      const finalMessages = messagesRef.current
        .map((m) =>
          m.id === assistantId
            ? {
                ...m,
                tools: m.tools?.map((t) => ({ ...t, running: false })),
                reasoning: m.reasoning?.trim() ? m.reasoning : undefined,
              }
            : m,
        )
        .filter((m) => m.role === 'user' || m.content.trim() || m.error || (m.tools && m.tools.length > 0));
      messagesRef.current = finalMessages;
      saveHistory(finalMessages);
      setMessages(finalMessages);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleClear = () => {
    applyMessages(() => []);
    saveHistory([]);
    setHintedAtCount(0);
    resetHintedAtCount();
  };

  const dismissCleanupHint = () => {
    setHintedAtCount(messages.length);
    saveHintedAtCount(messages.length);
  };

  const hints = useMemo(
    () => [
      message('assistant.hint.queues'),
      message('assistant.hint.myIssues'),
      message('assistant.hint.weekWorklogs'),
      message('assistant.hint.createIssue'),
    ],
    [message],
  );

  const renderToolCall = (tool: TToolCallUi, key: string) => (
    <div key={key} className={clsx(styles.toolCard, tool.isError && styles.toolCardError)}>
      <div className={styles.toolHeader}>
        <ToolOutlined style={{ color: token.colorPrimary }} />
        <Typography.Text code style={{ fontSize: token.fontSizeSM }}>
          {tool.name}
        </Typography.Text>
        {tool.running ? (
          <Space size={4}>
            <Spin size="small" />
            <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
              {message('assistant.tool.running')}
            </Typography.Text>
          </Space>
        ) : (
          <Tag color={tool.isError ? 'error' : 'success'} style={{ marginInlineEnd: 0 }}>
            {tool.isError ? '×' : '✓'}
          </Tag>
        )}
      </div>
      {tool.args && tool.args !== '{}' && <pre className={styles.toolPre}>{tool.args}</pre>}
      {tool.result && (
        <Collapse
          ghost
          size="small"
          items={[
            {
              key: 'result',
              label: (
                <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
                  {message('assistant.tool.result')}
                </Typography.Text>
              ),
              children: <pre className={styles.toolPre}>{tool.result}</pre>,
            },
          ]}
        />
      )}
    </div>
  );

  const renderMessage = (msg: TChatUiMessage, isStreamingMessage: boolean) => {
    if (msg.role === 'user') {
      return (
        <div key={msg.id} className={clsx(styles.messageRow, styles.messageRowUser)}>
          <div className={styles.bubbleUser} style={{ background: token.colorPrimaryBg, color: token.colorText }}>
            {msg.content}
          </div>
        </div>
      );
    }
    const isEmpty = !msg.content.trim() && !msg.error && !(msg.tools && msg.tools.length > 0) && !msg.reasoning;
    const runningTool = msg.tools?.filter((t) => t.running).at(-1);
    const statusText = runningTool
      ? message('assistant.status.tool', { name: runningTool.name })
      : isEmpty
        ? message('assistant.status.thinking')
        : null;
    return (
      <div key={msg.id} className={styles.messageRow}>
        <Avatar
          size={28}
          src={AVATAR_SRC}
          icon={<AIIcon style={{ color: token.colorPrimary, fontSize: 14 }} />}
          className={styles.assistantAvatar}
        />
        <div className={styles.bubbleAssistant} style={{ background: token.colorFillQuaternary }}>
          {msg.reasoning && (
            <Collapse
              ghost
              size="small"
              items={[
                {
                  key: 'reasoning',
                  label: (
                    <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
                      {message('assistant.thinking')}
                    </Typography.Text>
                  ),
                  children: <pre className={clsx(styles.toolPre, styles.reasoningPre)}>{msg.reasoning}</pre>,
                },
              ]}
            />
          )}
          {msg.tools?.map((tool, toolIndex) => renderToolCall(tool, `${msg.id}-${toolIndex}`))}
          {msg.content && (
            <div className={styles.markdown}>
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  a: (props) => <a {...props} target="_blank" rel="noreferrer" />,
                }}
              >
                {msg.content}
              </ReactMarkdown>
            </div>
          )}
          {isStreamingMessage && isLoading && (
            <Space size={8} className={styles.statusRow}>
              <Spin size="small" />
              {statusText && (
                <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
                  {statusText}
                </Typography.Text>
              )}
            </Space>
          )}
          {msg.error && (
            <Typography.Text type="danger" style={{ fontSize: token.fontSizeSM }}>
              {msg.error}
            </Typography.Text>
          )}
        </div>
      </div>
    );
  };

  const showHints = !isLoading && messages.length === 0;

  return (
    <Drawer
      title={message('assistant.title')}
      placement="right"
      width={480}
      open={open}
      onClose={onClose}
      destroyOnClose
      extra={
        <Popconfirm
          title={message('assistant.clear.confirm')}
          onConfirm={handleClear}
          okText={message('assistant.clear')}
          okButtonProps={{ danger: true }}
        >
          <Button type="text" size="small" icon={<ClearOutlined />} />
        </Popconfirm>
      }
      styles={{ body: { display: 'flex', flexDirection: 'column', padding: 12, gap: 8 } }}
    >
      <div className={styles.messages}>
        {showHints && (
          <div className={styles.welcome}>
            <Avatar size={64} src={AVATAR_SRC} icon={<AIIcon style={{ color: token.colorPrimary, fontSize: 28 }} />} />
            <Typography.Paragraph type="secondary">{message('assistant.welcome')}</Typography.Paragraph>
            <Space direction="vertical" size={4} wrap>
              {hints.map((hint) => (
                <Button key={hint} size="small" onClick={() => handleSend(hint)}>
                  {hint}
                </Button>
              ))}
            </Space>
          </div>
        )}
        {messages.map((msg, index) => renderMessage(msg, index === messages.length - 1))}
        <div ref={messagesEndRef} />
      </div>
      {showCleanupHint && messages.length >= HINT_MIN_MESSAGES && (
        <Alert
          type="info"
          showIcon
          closable
          onClose={dismissCleanupHint}
          message={message('assistant.cleanup.hint', { count: messages.length })}
          action={
            <Popconfirm
              title={message('assistant.clear.confirm')}
              onConfirm={handleClear}
              okText={message('assistant.clear')}
              okButtonProps={{ danger: true }}
            >
              <Button size="small" danger>
                {message('assistant.clear')}
              </Button>
            </Popconfirm>
          }
        />
      )}
      <div className={styles.inputArea}>
        <Input.TextArea
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder={message('assistant.placeholder')}
          autoSize={{ minRows: 1, maxRows: 5 }}
          disabled={isLoading}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              handleSend(inputValue);
            }
          }}
        />
        {isLoading ? (
          <Button danger icon={<StopOutlined />} onClick={handleStop}>
            {message('assistant.stop')}
          </Button>
        ) : (
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={() => handleSend(inputValue)}
            disabled={!inputValue.trim()}
          />
        )}
      </div>
    </Drawer>
  );
}

export default AssistantChatDrawer;
