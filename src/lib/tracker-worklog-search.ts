/**
 * Worklog search via the Tracker REST API (POST /v3/worklog/_search).
 *
 * The MCP server only exposes per-issue worklog listing with no date filter
 * (list_issue_worklogs pages from the oldest record), which makes "how much
 * did I log this week" extremely expensive. The REST endpoint filters by the
 * spent date across the whole organization in a single request, so the
 * assistant route exposes it as an extra tool.
 *
 * The createdBy filter only accepts Tracker uids (the ones /v3/users returns);
 * logins and foreign id flavors are rejected with 422, so an author given as a
 * login is resolved to a uid here before searching.
 */

import { callTrackerTool } from 'lib/tracker-mcp';

const TRACKER_API_BASE = 'https://api.tracker.yandex.net/v3';
const TRACKER_WORKLOG_SEARCH_URL = `${TRACKER_API_BASE}/worklog/_search`;
const MAX_RECORDS = 1000;

export type TSearchWorklogsArgs = {
  startFrom: string;
  startTo: string;
  author?: string;
};

/** Identity of the user the assistant is chatting with, taken from /v3/myself. */
export type TSearchWorklogsUser = {
  login?: string;
  uid?: string;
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

type TAbortSignal = RequestInit['signal'];

type TTrackerUser = {
  uid?: string | number;
  login?: string;
  display?: string;
};

async function fetchUser(
  idOrLogin: string,
  headers: Record<string, string>,
  signal?: TAbortSignal,
): Promise<TTrackerUser | null> {
  const res = await fetch(`${TRACKER_API_BASE}/users/${encodeURIComponent(idOrLogin)}`, { headers, signal });
  if (!res.ok) return null;
  try {
    return (await res.json()) as TTrackerUser;
  } catch {
    return null;
  }
}

/**
 * Resolves an author to the Tracker uid that the worklog _search createdBy
 * filter accepts. The literal "me" and the caller's own login are answered
 * from the /v3/myself identity without extra requests. Everything else goes
 * through /v3/users/{value} first (logins resolve there, but numeric logins
 * are treated as uids and 404), then through the find_user MCP tool.
 */
export async function resolveAuthorUid(
  author: string,
  headers: Record<string, string>,
  signal?: TAbortSignal,
  currentUser?: TSearchWorklogsUser,
): Promise<string> {
  if (currentUser?.uid) {
    const normalized = author.trim().toLowerCase();
    const ownLogin = currentUser.login?.toLowerCase();
    if (normalized === 'me' || (ownLogin && normalized === ownLogin)) {
      return currentUser.uid;
    }
  }
  const direct = await fetchUser(author, headers, signal);
  if (direct?.uid !== undefined && direct.uid !== null) {
    return String(direct.uid);
  }
  try {
    const found = await callTrackerTool('find_user', { query: author }, headers, signal);
    type TFindUserPayload = { users?: Array<{ id?: string }>; exactMatchIds?: string[] };
    // callTrackerTool flattens the MCP content array ("Found N matching users."
    // followed by the JSON payload), so parse the JSON object inside the text
    // instead of the whole string.
    let parsed: TFindUserPayload | null = null;
    const jsonStart = found.text.indexOf('{');
    if (jsonStart >= 0) {
      try {
        parsed = JSON.parse(found.text.slice(jsonStart)) as TFindUserPayload;
      } catch {
        parsed = null;
      }
    }
    const candidate = parsed?.exactMatchIds?.[0] ?? parsed?.users?.find((u) => typeof u.id === 'string')?.id;
    if (candidate) {
      const user = await fetchUser(candidate, headers, signal);
      if (user?.uid !== undefined && user.uid !== null) return String(user.uid);
    }
  } catch {
    // find_user unavailable or returned nothing — fall through to the error.
  }
  throw new Error(
    `Не удалось определить пользователя "${author}" для фильтра списаний. Для себя передавай author: "me", для других — логин из find_user.`,
  );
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
  signal?: TAbortSignal,
  currentUser?: TSearchWorklogsUser,
): Promise<TSearchWorklogsResult> {
  // The API treats a bare date in `to` as midnight of that day, so a
  // same-day or week-end range silently drops records logged during that
  // day (verified: from=to=2026-12-08 finds nothing for a 06:00 UTC record,
  // while to=...T23:59:59 finds it). Widen date-only bounds to full days.
  const body: Record<string, unknown> = {
    start: { from: `${args.startFrom}T00:00:00`, to: `${args.startTo}T23:59:59` },
  };
  if (args.author) {
    body.createdBy = await resolveAuthorUid(args.author, headers, signal, currentUser);
  }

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
