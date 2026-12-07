import {
  buildAssistantScreenContext,
  formatAssistantScreenContext,
  sanitizeAssistantScreenContext,
} from 'lib/assistant-screen-context';

const tracksData = {
  date2Tracks: {
    '2026-11-23T00:00:00+03:00': [
      { id: 1, issueKey: 'DATALM-1', comment: 'правки UI', start: '2026-11-23T10:00:00', duration: 'PT2H30M' },
      { id: 2, issueKey: 'DATALM-1', comment: '', start: '2026-11-23T14:00:00', duration: 'PT1H' },
    ],
    '2026-11-24T00:00:00+03:00': [
      { id: 3, issueKey: 'TREK-9', comment: 'созвон', start: '2026-11-24T11:00:00', duration: 'PT25M' },
    ],
    // business day: PT1D must count as 8 h, matching the UI's totals
    '2026-11-25T00:00:00+03:00': [
      { id: 4, issueKey: 'NEW-1', comment: 'день задачи', start: '2026-11-25T09:00:00', duration: 'P1D' },
    ],
  },
  list: [],
  issueKeyList: ['DATALM-1', 'TREK-9', 'NEW-1'],
  issueKey2Tracks: {},
} as never;

describe('buildAssistantScreenContext', () => {
  it('aggregates tracks by issue, day and total', () => {
    const ctx = buildAssistantScreenContext({
      tab: 'tracks',
      from: '2026-11-23',
      to: '2026-11-29',
      user: { uid: 123, login: 'anna', display: 'Анна Чернобай' },
      tracksData,
    });

    expect(ctx.tracks?.count).toBe(4);
    expect(ctx.tracks?.totalMinutes).toBe(2 * 60 + 30 + 60 + 25 + 8 * 60);
    expect(ctx.tracks?.byIssue).toEqual([
      { key: 'NEW-1', summary: undefined, minutes: 480, count: 1 },
      { key: 'DATALM-1', summary: undefined, minutes: 210, count: 2 },
      { key: 'TREK-9', summary: undefined, minutes: 25, count: 1 },
    ]);
    expect(ctx.tracks?.byDay).toEqual([
      { date: '2026-11-23', minutes: 210 },
      { date: '2026-11-24', minutes: 25 },
      { date: '2026-11-25', minutes: 480 },
    ]);
    expect(ctx.tracks?.recent.map((t) => t.comment)).toEqual(['правки UI', undefined, 'созвон', 'день задачи']);
  });

  it('maps board issues and keeps the total count', () => {
    const issues = Array.from({ length: 70 }, (_, i) => ({
      key: `DATALM-${i}`,
      summary: `Задача ${i}`,
      status: { display: 'Нужно сделать', key: 'todo' },
    }));
    const ctx = buildAssistantScreenContext({ tab: 'tracks', from: '2026-11-23', to: '2026-11-29', issues });

    expect(ctx.issuesTotal).toBe(70);
    expect(ctx.issues).toHaveLength(60);
    expect(ctx.issues?.[0]).toEqual({ key: 'DATALM-0', summary: 'Задача 0', status: 'Нужно сделать' });
  });

  it('builds issue summary rows with member display names', () => {
    const ctx = buildAssistantScreenContext({
      tab: 'reports',
      from: '2026-11-23',
      to: '2026-11-29',
      report: {
        type: 'issueSummary',
        team: { id: 'team-1', name: 'Команда А', members: [{ uid: 123, display: 'Анна' }] },
        issueSummaryRows: [
          {
            issueKey: 'DATALM-1',
            issueSummary: 'Сделать X',
            users: { 123: { hours: 4, minutes: 30, seconds: 0 }, 999: { hours: 1, minutes: 0, seconds: 0 } },
            total: { hours: 5, minutes: 30, seconds: 0 },
          },
        ],
      },
    });

    expect(ctx.report?.issueSummary).toEqual([
      {
        key: 'DATALM-1',
        summary: 'Сделать X',
        minutes: 330,
        byUser: [
          { uid: 123, display: 'Анна', minutes: 270 },
          { uid: 999, display: undefined, minutes: 60 },
        ],
      },
    ]);
  });
});

describe('sanitizeAssistantScreenContext', () => {
  it('rebuilds a valid snapshot with known fields only', () => {
    const ctx = buildAssistantScreenContext({
      tab: 'tracks',
      from: '2026-11-23',
      to: '2026-11-29',
      user: { uid: 123, login: 'anna', display: 'Анна' },
      tracksData,
    });
    const sanitized = sanitizeAssistantScreenContext(ctx);

    expect(sanitized).not.toBeNull();
    expect(sanitized?.tab).toBe('tracks');
    expect(sanitized?.user).toEqual({ uid: 123, login: 'anna', display: 'Анна' });
    expect(sanitized?.tracks?.totalMinutes).toBe(715);
    // no extra keys survive
    expect(Object.keys(sanitized?.tracks?.byIssue?.[0] ?? {}).sort()).toEqual(['count', 'key', 'minutes', 'summary']);
  });

  it('drops garbage and caps oversized arrays', () => {
    const issues = Array.from({ length: 100 }, (_, i) => ({ key: `K-${i}`, summary: 'x'.repeat(500) }));
    const sanitized = sanitizeAssistantScreenContext({
      tab: 'tracks',
      from: '2026-11-23',
      to: '2026-11-29',
      issues,
      junk: 'nope',
    });

    expect(sanitized?.issues).toHaveLength(60);
    expect(sanitized?.issues?.[0].summary).toHaveLength(200);
    expect(sanitized && 'junk' in sanitized).toBe(false);
  });

  it('returns null for non-objects', () => {
    expect(sanitizeAssistantScreenContext(null)).toBeNull();
    expect(sanitizeAssistantScreenContext('str')).toBeNull();
    expect(sanitizeAssistantScreenContext(undefined)).toBeNull();
  });
});

describe('formatAssistantScreenContext', () => {
  it('renders the full block in Russian with totals', () => {
    const ctx = buildAssistantScreenContext({
      tab: 'tracks',
      from: '2026-11-23',
      to: '2026-11-29',
      user: { uid: 123, login: 'anna', display: 'Анна Чернобай' },
      issues: [{ key: 'DATALM-1', summary: 'Сделать X', status: { display: 'Нужно сделать' } }],
      tracksData,
    });
    const text = formatAssistantScreenContext(ctx);

    expect(text).toContain('Текущее состояние экрана timesheeter');
    expect(text).toContain('Вкладка: Таймшиты');
    expect(text).toContain('Период на экране: 2026-11-23 — 2026-11-29');
    expect(text).toContain('Анна Чернобай, uid 123, login anna');
    expect(text).toContain('DATALM-1 «Сделать X» [Нужно сделать]');
    expect(text).toContain('всего 11 ч 55 м, 4 зап.');
    expect(text).toContain('NEW-1 — 8 ч (1 зап.)');
    expect(text).toContain('2026-11-25 — 8 ч');
    expect(text).toContain('2026-11-24 TREK-9 25 м «созвон»');
    expect(text).toContain('DATALM-1 — 3 ч 30 м (2 зап.)');
    expect(text).toContain('2026-11-23 — 3 ч 30 м');
  });

  it('renders an empty period without tracks', () => {
    const text = formatAssistantScreenContext({
      tab: 'calendar',
      from: '2026-11-23',
      to: '2026-11-29',
      tracks: { count: 0, totalMinutes: 0, byIssue: [], byDay: [], recent: [] },
    });

    expect(text).toContain('Вкладка: Календарь');
    expect(text).toContain('записей нет');
  });

  it('renders the report section with per-user minutes', () => {
    const ctx = buildAssistantScreenContext({
      tab: 'reports',
      from: '2026-11-23',
      to: '2026-11-29',
      report: {
        type: 'issueSummary',
        team: { id: 'team-1', name: 'Команда А', members: [{ uid: 123, display: 'Анна' }] },
        issueSummaryRows: [
          {
            issueKey: 'DATALM-1',
            issueSummary: 'Сделать X',
            users: { 123: { hours: 4, minutes: 30, seconds: 0 } },
            total: { hours: 4, minutes: 30, seconds: 0 },
          },
        ],
      },
    });
    const text = formatAssistantScreenContext(ctx);

    expect(text).toContain('Отчёт (issueSummary), команда «Команда А»');
    expect(text).toContain('Анна (uid 123)');
    expect(text).toContain('DATALM-1 «Сделать X» — 4 ч 30 м [Анна — 4 ч 30 м]');
  });
});
