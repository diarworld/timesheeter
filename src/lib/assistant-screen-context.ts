import { TTrack, TTransformedTracks } from 'entities/track/common/model/types';
import { TIssueSummaryRow } from 'entities/track/common/lib/transform-tracks-by-issue';
import { isoDurationToBusinessMs } from 'entities/track/common/lib/iso-duration-to-business-ms';

/**
 * A snapshot of what the user currently sees in the timesheeter UI
 * (tab, period, selected user, board issues, worklogs, report). Built on
 * the client at render time and sent alongside chat history so the
 * assistant can answer "what is on my screen" questions without tools.
 */
export type TAssistantScreenUser = {
  uid?: number;
  login?: string;
  display?: string;
};

export type TAssistantScreenIssue = {
  key: string;
  summary?: string;
  status?: string;
};

export type TAssistantScreenTrackAgg = {
  key: string;
  summary?: string;
  minutes: number;
  count: number;
};

export type TAssistantScreenDayAgg = {
  date: string;
  minutes: number;
};

export type TAssistantScreenRecentTrack = {
  date: string;
  key: string;
  minutes: number;
  comment?: string;
};

export type TAssistantScreenContext = {
  tab: string;
  from: string;
  to: string;
  user?: TAssistantScreenUser | null;
  issues?: TAssistantScreenIssue[];
  issuesTotal?: number;
  tracks?: {
    count: number;
    totalMinutes: number;
    byIssue: TAssistantScreenTrackAgg[];
    byDay: TAssistantScreenDayAgg[];
    recent: TAssistantScreenRecentTrack[];
  };
  report?: {
    type: string;
    team?: {
      id: string;
      name?: string;
      members?: { uid: number; display?: string }[];
    } | null;
    issueSummary?: {
      key: string;
      summary?: string;
      minutes: number;
      byUser: { uid: number; display?: string; minutes: number }[];
    }[];
  };
};

// Caps keep the prompt bounded whatever the user has on screen.
const MAX_ISSUES = 60;
const MAX_BY_ISSUE = 60;
const MAX_BY_DAY = 31;
const MAX_RECENT = 30;
const MAX_ROWS = 60;
const MAX_BY_USER = 30;
const MAX_MEMBERS = 100;

type TIssueLike = {
  key: string;
  summary?: string;
  status?: { display?: string; key?: string };
};

type TReportInput = {
  type: string;
  team?: { id: string; name?: string; members?: { uid: number; display?: string }[] } | null;
  issueSummaryRows?: TIssueSummaryRow[];
};

// Durations may come in business units (PT1D = 1 business day = 8 h in the
// UI's terms), so reuse the app-wide business converter instead of parsing
// ISO durations with calendar units.
const isoDurationToMinutes = (duration: TTrack['duration']): number => {
  const ms = isoDurationToBusinessMs(duration);
  return ms === null ? 0 : Math.round(ms / 60000);
};

const dayOfDateKey = (dateKey: string): string => dateKey.slice(0, 10);

export function buildAssistantScreenContext(params: {
  tab: string;
  from: string;
  to: string;
  user?: TAssistantScreenUser | null;
  issues?: TIssueLike[];
  tracksData?: TTransformedTracks | undefined;
  report?: TReportInput | undefined;
}): TAssistantScreenContext {
  const { tab, from, to, user, issues, tracksData, report } = params;

  const issueList = (issues ?? []).map((i) => ({
    key: i.key,
    summary: i.summary,
    status: i.status?.display ?? i.status?.key,
  }));

  const byIssue = new Map<string, TAssistantScreenTrackAgg>();
  const byDay = new Map<string, number>();
  const recent: TAssistantScreenRecentTrack[] = [];
  let count = 0;
  let totalMinutes = 0;

  for (const [dateKey, tracks] of Object.entries(tracksData?.date2Tracks ?? {})) {
    let dayMinutes = 0;
    for (const track of tracks as TTrack[]) {
      const minutes = isoDurationToMinutes(track.duration);
      count += 1;
      totalMinutes += minutes;
      dayMinutes += minutes;

      const key = track.issueKey;
      const agg = byIssue.get(key) ?? { key, summary: track.issueSummary, minutes: 0, count: 0 };
      agg.minutes += minutes;
      agg.count += 1;
      if (!agg.summary && track.issueSummary) agg.summary = track.issueSummary;
      byIssue.set(key, agg);

      recent.push({
        date: dayOfDateKey(dateKey),
        key,
        minutes,
        comment: track.comment || undefined,
      });
    }
    if (dayMinutes > 0) byDay.set(dayOfDateKey(dateKey), dayMinutes);
  }

  const memberDisplay = new Map<number, string>();
  for (const m of report?.team?.members ?? []) {
    if (typeof m?.uid === 'number' && m.display) memberDisplay.set(m.uid, m.display);
  }

  const issueSummary = (report?.issueSummaryRows ?? []).map((row) => ({
    key: row.issueKey,
    summary: row.issueSummary || undefined,
    minutes: isoDurationToMinutes(`PT${row.total?.hours ?? 0}H${row.total?.minutes ?? 0}M${row.total?.seconds ?? 0}S`),
    byUser: Object.entries(row.users ?? {})
      .slice(0, MAX_BY_USER)
      .map(([uidStr, d]) => ({
        uid: Number(uidStr),
        display: memberDisplay.get(Number(uidStr)),
        minutes: isoDurationToMinutes(`PT${d?.hours ?? 0}H${d?.minutes ?? 0}M${d?.seconds ?? 0}S`),
      })),
  }));

  return {
    tab,
    from,
    to,
    user: user ?? null,
    issues: issueList.slice(0, MAX_ISSUES),
    issuesTotal: issueList.length,
    tracks: {
      count,
      totalMinutes,
      byIssue: [...byIssue.values()].sort((a, b) => b.minutes - a.minutes).slice(0, MAX_BY_ISSUE),
      byDay: [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, MAX_BY_DAY)
        .map(([date, minutes]) => ({ date, minutes })),
      recent: recent.slice(-MAX_RECENT),
    },
    report: report
      ? {
          type: report.type,
          team: report.team
            ? {
                id: report.team.id,
                name: report.team.name,
                members: (report.team.members ?? []).slice(0, MAX_MEMBERS),
              }
            : null,
          issueSummary: issueSummary.slice(0, MAX_ROWS),
        }
      : undefined,
  };
}

const capStr = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Server-side validation: rebuild the client-sent snapshot field by field, with caps. */
export function sanitizeAssistantScreenContext(input: unknown): TAssistantScreenContext | null {
  if (typeof input !== 'object' || input === null) return null;
  const raw = input as Record<string, unknown>;

  const userRaw = raw.user as Record<string, unknown> | null | undefined;
  const user: TAssistantScreenUser | null =
    userRaw && typeof userRaw === 'object'
      ? {
          uid: num(userRaw.uid),
          login: capStr(userRaw.login, 64),
          display: capStr(userRaw.display, 120),
        }
      : null;

  const issues = Array.isArray(raw.issues)
    ? raw.issues.slice(0, MAX_ISSUES).flatMap((i) => {
        if (typeof i !== 'object' || i === null) return [];
        const r = i as Record<string, unknown>;
        const key = capStr(r.key, 32);
        return key ? [{ key, summary: capStr(r.summary, 200), status: capStr(r.status, 60) }] : [];
      })
    : undefined;

  const tracksRaw = raw.tracks as Record<string, unknown> | null | undefined;
  const tracks =
    tracksRaw && typeof tracksRaw === 'object'
      ? {
          count: num(tracksRaw.count) ?? 0,
          totalMinutes: num(tracksRaw.totalMinutes) ?? 0,
          byIssue: (Array.isArray(tracksRaw.byIssue) ? tracksRaw.byIssue : []).slice(0, MAX_BY_ISSUE).flatMap((a) => {
            if (typeof a !== 'object' || a === null) return [];
            const r = a as Record<string, unknown>;
            const key = capStr(r.key, 32);
            return key
              ? [{ key, summary: capStr(r.summary, 200), minutes: num(r.minutes) ?? 0, count: num(r.count) ?? 0 }]
              : [];
          }),
          byDay: (Array.isArray(tracksRaw.byDay) ? tracksRaw.byDay : []).slice(0, MAX_BY_DAY).flatMap((a) => {
            if (typeof a !== 'object' || a === null) return [];
            const r = a as Record<string, unknown>;
            const date = capStr(r.date, 32);
            return date ? [{ date, minutes: num(r.minutes) ?? 0 }] : [];
          }),
          recent: (Array.isArray(tracksRaw.recent) ? tracksRaw.recent : []).slice(-MAX_RECENT).flatMap((a) => {
            if (typeof a !== 'object' || a === null) return [];
            const r = a as Record<string, unknown>;
            const key = capStr(r.key, 32);
            const date = capStr(r.date, 32);
            return key && date ? [{ date, key, minutes: num(r.minutes) ?? 0, comment: capStr(r.comment, 200) }] : [];
          }),
        }
      : undefined;

  const reportRaw = raw.report as Record<string, unknown> | null | undefined;
  let report: TAssistantScreenContext['report'];
  if (reportRaw && typeof reportRaw === 'object') {
    const teamRaw = reportRaw.team as Record<string, unknown> | null | undefined;
    report = {
      type: capStr(reportRaw.type, 40) ?? '',
      team:
        teamRaw && typeof teamRaw === 'object' && typeof teamRaw.id === 'string'
          ? {
              id: teamRaw.id.slice(0, 64),
              name: capStr(teamRaw.name, 120),
              members: (Array.isArray(teamRaw.members) ? teamRaw.members : []).slice(0, MAX_MEMBERS).flatMap((m) => {
                if (typeof m !== 'object' || m === null) return [];
                const r = m as Record<string, unknown>;
                return typeof r.uid === 'number' ? [{ uid: r.uid, display: capStr(r.display, 120) }] : [];
              }),
            }
          : null,
      issueSummary: (Array.isArray(reportRaw.issueSummary) ? reportRaw.issueSummary : [])
        .slice(0, MAX_ROWS)
        .flatMap((row) => {
          if (typeof row !== 'object' || row === null) return [];
          const r = row as Record<string, unknown>;
          const key = capStr(r.key, 32);
          if (!key) return [];
          return [
            {
              key,
              summary: capStr(r.summary, 200),
              minutes: num(r.minutes) ?? 0,
              byUser: (Array.isArray(r.byUser) ? r.byUser : []).slice(0, MAX_BY_USER).flatMap((u) => {
                if (typeof u !== 'object' || u === null) return [];
                const ur = u as Record<string, unknown>;
                return typeof ur.uid === 'number'
                  ? [{ uid: ur.uid, display: capStr(ur.display, 120), minutes: num(ur.minutes) ?? 0 }]
                  : [];
              }),
            },
          ];
        }),
    };
  }

  return {
    tab: capStr(raw.tab, 40) ?? '',
    from: capStr(raw.from, 32) ?? '',
    to: capStr(raw.to, 32) ?? '',
    user,
    issues,
    issuesTotal: num(raw.issuesTotal),
    tracks,
    report,
  };
}

export function formatAssistantMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h} ч ${m} м`;
  if (h > 0) return `${h} ч`;
  return `${m} м`;
}

const TAB_TITLES: Record<string, string> = {
  tracks: 'Таймшиты',
  calendar: 'Календарь',
  reports: 'Отчёты',
};

/** Renders the snapshot as a Russian text block appended to the system prompt. */
export function formatAssistantScreenContext(ctx: TAssistantScreenContext): string {
  const lines: string[] = [
    '=== Текущее состояние экрана timesheeter ===',
    'Это автоматический снимок того, что открыто у пользователя (не слова пользователя). Для вопросов о данных на экране опирайся на эти числа, они достоверны.',
    `Вкладка: ${TAB_TITLES[ctx.tab] ?? ctx.tab}${ctx.tab && !TAB_TITLES[ctx.tab] ? ` (${ctx.tab})` : ''}`,
  ];
  if (ctx.from || ctx.to) lines.push(`Период на экране: ${ctx.from || '?'} — ${ctx.to || '?'}`);
  if (ctx.user && (ctx.user.display || ctx.user.login || ctx.user.uid !== undefined)) {
    const parts: string[] = [];
    if (ctx.user.display) parts.push(ctx.user.display);
    if (ctx.user.uid !== undefined) parts.push(`uid ${ctx.user.uid}`);
    if (ctx.user.login) parts.push(`login ${ctx.user.login}`);
    lines.push(`Выбранный пользователь: ${parts.join(', ')}`);
  }
  if (ctx.issues && ctx.issues.length > 0) {
    const total = ctx.issuesTotal ?? ctx.issues.length;
    lines.push(
      `Задачи на доске (${ctx.issues.length} из ${total}): ${ctx.issues
        .map((i) => `${i.key}${i.summary ? ` «${i.summary}»` : ''}${i.status ? ` [${i.status}]` : ''}`)
        .join('; ')}`,
    );
  }
  if (ctx.tracks && ctx.tracks.count > 0) {
    lines.push(
      `Списания выбранного пользователя за период: всего ${formatAssistantMinutes(ctx.tracks.totalMinutes)}, ${ctx.tracks.count} зап.`,
    );
    if (ctx.tracks.byIssue.length > 0) {
      lines.push(
        `По задачам: ${ctx.tracks.byIssue
          .map(
            (a) =>
              `${a.key}${a.summary ? ` «${a.summary}»` : ''} — ${formatAssistantMinutes(a.minutes)} (${a.count} зап.)`,
          )
          .join('; ')}`,
      );
    }
    if (ctx.tracks.byDay.length > 0) {
      lines.push(
        `По дням: ${ctx.tracks.byDay.map((d) => `${d.date} — ${formatAssistantMinutes(d.minutes)}`).join('; ')}`,
      );
    }
    if (ctx.tracks.recent.length > 0) {
      lines.push(
        `Последние записи: ${ctx.tracks.recent
          .map((t) => `${t.date} ${t.key} ${formatAssistantMinutes(t.minutes)}${t.comment ? ` «${t.comment}»` : ''}`)
          .join('; ')}`,
      );
    }
  } else if (ctx.tracks) {
    lines.push('Списания выбранного пользователя за период: записей нет.');
  }
  if (ctx.report) {
    const team = ctx.report.team;
    if (team) {
      const members = (team.members ?? [])
        .slice(0, MAX_MEMBERS)
        .map((m) => `${m.display ?? '?'} (uid ${m.uid})`)
        .join(', ');
      lines.push(`Отчёт (${ctx.report.type}), команда «${team.name ?? team.id}»${members ? `: ${members}` : ''}`);
    } else {
      lines.push(`Отчёт (${ctx.report.type})`);
    }
    if (ctx.report.issueSummary && ctx.report.issueSummary.length > 0) {
      lines.push(
        `Итоги по задачам в отчёте: ${ctx.report.issueSummary
          .map(
            (row) =>
              `${row.key}${row.summary ? ` «${row.summary}»` : ''} — ${formatAssistantMinutes(row.minutes)}${
                row.byUser.length > 0
                  ? ` [${row.byUser.map((u) => `${u.display ?? `uid ${u.uid}`} — ${formatAssistantMinutes(u.minutes)}`).join('; ')}]`
                  : ''
              }`,
          )
          .join('; ')}`,
      );
    }
  }
  return lines.filter(Boolean).join('\n');
}
