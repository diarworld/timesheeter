/**
 * Worklog search via the Tracker REST API (POST /v3/worklog/_search).
 *
 * The MCP server only exposes per-issue worklog listing with no date filter
 * (list_issue_worklogs pages from the oldest record), which makes "how much
 * did I log this week" extremely expensive. The REST endpoint filters by the
 * spent date across the whole organization in a single request, so the
 * assistant route exposes it as an extra tool.
 */

const TRACKER_WORKLOG_SEARCH_URL = 'https://api.tracker.yandex.net/v3/worklog/_search';
const MAX_RECORDS = 1000;

export type TSearchWorklogsArgs = {
  startFrom: string;
  startTo: string;
  author?: string;
};

export type TWorklogRecord = {
  issue: string;
  start: string;
  duration: string;
  author: string;
  comment: string;
};

export type TSearchWorklogsResult = {
  total: number;
  truncated: boolean;
  worklogs: TWorklogRecord[];
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateWorklogSearchArgs(args: Record<string, unknown>): TSearchWorklogsArgs {
  const startFrom = typeof args.startFrom === 'string' ? args.startFrom.trim() : '';
  const startTo = typeof args.startTo === 'string' ? args.startTo.trim() : '';
  const author = typeof args.author === 'string' && args.author.trim() ? args.author.trim() : undefined;
  if (!DATE_RE.test(startFrom) || !DATE_RE.test(startTo)) {
    throw new Error('startFrom and startTo are required dates in YYYY-MM-DD format');
  }
  return { startFrom, startTo, author };
}

type TRawWorklog = {
  issue?: { key?: string; display?: string };
  start?: string;
  duration?: string;
  comment?: string;
  createdBy?: { login?: string; display?: string };
};

export async function searchWorklogs(
  args: TSearchWorklogsArgs,
  headers: Record<string, string>,
  signal?: RequestInit['signal'],
): Promise<TSearchWorklogsResult> {
  const body: Record<string, unknown> = { start: { from: args.startFrom, to: args.startTo } };
  if (args.author) body.createdBy = args.author;

  const res = await fetch(`${TRACKER_WORKLOG_SEARCH_URL}?perPage=${MAX_RECORDS}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Tracker worklog search ${res.status}: ${text.slice(0, 300)}`);
  }
  const raw = JSON.parse(text) as TRawWorklog[];
  const records = Array.isArray(raw) ? raw : [];
  return {
    total: records.length,
    truncated: records.length >= MAX_RECORDS,
    worklogs: records.map((w) => ({
      issue: w.issue?.key ?? '',
      start: (w.start ?? '').slice(0, 10),
      duration: w.duration ?? '',
      author: w.createdBy?.display ?? w.createdBy?.login ?? '',
      comment: w.comment ?? '',
    })),
  };
}
