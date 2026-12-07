import { searchWorklogs, validateWorklogSearchArgs } from 'lib/tracker-worklog-search';

jest.mock('lib/tracker-mcp', () => ({
  callTrackerTool: jest.fn(),
}));

import { callTrackerTool } from 'lib/tracker-mcp';

const findUserMock = callTrackerTool as jest.Mock;

describe('validateWorklogSearchArgs', () => {
  it('accepts YYYY-MM-DD dates and optional author', () => {
    expect(validateWorklogSearchArgs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: 'i.ivanov' })).toEqual({
      startFrom: '2026-12-01',
      startTo: '2026-12-07',
      author: 'i.ivanov',
    });
  });

  it('drops empty author', () => {
    expect(
      validateWorklogSearchArgs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: '  ' }).author,
    ).toBeUndefined();
  });

  it('rejects malformed dates', () => {
    expect(() => validateWorklogSearchArgs({ startFrom: '01.12.2026', startTo: '2026-12-07' })).toThrow();
    expect(() => validateWorklogSearchArgs({ startTo: '2026-12-07' })).toThrow();
  });
});

describe('searchWorklogs', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    findUserMock.mockReset();
  });

  function mockFetch(handler: (url: string) => { status?: number; body: unknown } | undefined) {
    global.fetch = jest.fn().mockImplementation((url: string | URL) => {
      const spec = handler(String(url));
      if (!spec)
        return Promise.resolve({ ok: true, text: () => Promise.resolve('[]'), json: () => Promise.resolve([]) });
      return Promise.resolve({
        ok: (spec.status ?? 200) < 400,
        status: spec.status ?? 200,
        text: () => Promise.resolve(typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body)),
        json: () => Promise.resolve(spec.body),
      });
    }) as unknown as typeof fetch;
  }

  it('posts _search with start range and maps records to a compact shape', async () => {
    mockFetch((url) =>
      url.includes('/worklog/_search')
        ? {
            body: [
              {
                issue: { key: 'TREK-1', display: 'Do things' },
                start: '2026-12-03T10:00:00.000+0300',
                duration: 'PT1H30M',
                comment: 'refactor',
                createdBy: { login: 'i.ivanov', display: 'Иван Иванов' },
              },
            ],
          }
        : undefined,
    );

    const result = await searchWorklogs(
      { startFrom: '2026-12-01', startTo: '2026-12-07' },
      { Authorization: 'OAuth t' },
    );

    expect(result.total).toBe(1);
    expect(result.truncated).toBe(false);
    expect(result.worklogs[0]).toEqual({
      issue: 'TREK-1',
      start: '2026-12-03',
      duration: 'PT1H30M',
      author: 'Иван Иванов',
      comment: 'refactor',
    });
  });

  it('resolves a login author to the tracker uid before searching', async () => {
    mockFetch((url) =>
      url.endsWith('/v3/users/ekushchenko')
        ? { body: { uid: '9000000000152820', login: '60115244', display: 'Елена Кущенко' } }
        : url.includes('/worklog/_search')
          ? {
              body: [
                {
                  issue: { key: 'TREK-2' },
                  start: '2026-12-04T09:00:00.000+0300',
                  duration: 'PT2H',
                  createdBy: { display: 'Елена Кущенко' },
                },
              ],
            }
          : undefined,
    );

    const result = await searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: 'ekushchenko' }, {});
    expect(result.total).toBe(1);
    const [, init] = (global.fetch as jest.Mock).mock.calls.find(([, i]) =>
      String((i as RequestInit).body).includes('createdBy'),
    );
    expect(JSON.parse((init as RequestInit).body as string).createdBy).toBe('9000000000152820');
  });

  it('answers "me" and the caller login from the current-user identity without extra requests', async () => {
    mockFetch((url) => (url.includes('/worklog/_search') ? { body: [] } : undefined));
    const currentUser = { login: '60073101', uid: '9000000000152705' };

    for (const author of ['me', 'ME', '60073101']) {
      (global.fetch as jest.Mock).mockClear();
      await searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07', author }, {}, undefined, currentUser);
      const [, init] = (global.fetch as jest.Mock).mock.calls.find(([, i]) =>
        String((i as RequestInit).body).includes('createdBy'),
      );
      expect(JSON.parse((init as RequestInit).body as string).createdBy).toBe('9000000000152705');
    }
    // no /v3/users or find_user traffic at all
    expect((global.fetch as jest.Mock).mock.calls.filter(([u]) => String(u).includes('/v3/users'))).toHaveLength(0);
    expect(findUserMock).not.toHaveBeenCalled();
  });

  it('falls back to find_user when /v3/users misses the author (numeric login)', async () => {
    // Real MCP shape: human-readable line followed by the JSON payload.
    findUserMock.mockResolvedValue({
      text: 'Found 1 matching users.\n{"users":[{"id":"9000000000152705","display":"Дмитрий Ибрагимов"}],"exactMatchIds":["9000000000152705"]}',
      isError: false,
    });
    mockFetch((url) =>
      url.endsWith('/v3/users/9000000000152705') ? { body: { uid: '9000000000152705', login: '60073101' } } : undefined,
    );

    const result = await searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: '60073101' }, {});
    expect(result.total).toBe(0);
    expect(findUserMock).toHaveBeenCalledWith('find_user', { query: '60073101' }, {}, undefined);
  });

  it('throws an actionable error when the author cannot be resolved', async () => {
    findUserMock.mockResolvedValue({ text: JSON.stringify({ users: [], exactMatchIds: [] }), isError: false });
    mockFetch((url) => (url.includes('/v3/users/') ? { status: 404, body: {} } : undefined));

    await expect(
      searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: '60073101' }, {}),
    ).rejects.toThrow('Не удалось определить пользователя');
  });

  it('widens date-only bounds to full days (bare to= would drop the last day)', async () => {
    mockFetch((url) => (url.includes('/worklog/_search') ? { body: [] } : undefined));

    await searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07' }, {});
    const [, init] = (global.fetch as jest.Mock).mock.calls.find(([, i]) =>
      String((i as RequestInit).body).includes('start'),
    );
    expect(JSON.parse((init as RequestInit).body as string).start).toEqual({
      from: '2026-12-01T00:00:00',
      to: '2026-12-07T23:59:59',
    });
  });

  it('surfaces API errors', async () => {
    mockFetch((url) => (url.includes('/worklog/_search') ? { status: 422, body: '{"errors":{}}' } : undefined));
    await expect(searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07' }, {})).rejects.toThrow(
      'Tracker worklog search 422',
    );
  });
});
