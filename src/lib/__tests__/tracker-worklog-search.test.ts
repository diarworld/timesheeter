import { searchWorklogs, validateWorklogSearchArgs } from 'lib/tracker-worklog-search';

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
  });

  it('posts _search with start range and maps records to a compact shape', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: () =>
        Promise.resolve(
          JSON.stringify([
            {
              issue: { key: 'TREK-1', display: 'Do things' },
              start: '2026-12-03T10:00:00.000+0300',
              duration: 'PT1H30M',
              comment: 'refactor',
              createdBy: { login: 'i.ivanov', display: 'Иван Иванов' },
            },
          ]),
        ),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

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
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ start: { from: '2026-12-01', to: '2026-12-07' } });
  });

  it('adds createdBy when author is passed', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve('[]') });
    global.fetch = fetchMock as unknown as typeof fetch;

    await searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07', author: 'i.ivanov' }, {});
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ start: { from: '2026-12-01', to: '2026-12-07' }, createdBy: 'i.ivanov' });
  });

  it('surfaces API errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: () => Promise.resolve('{"errors":{}}'),
    }) as unknown as typeof fetch;
    await expect(searchWorklogs({ startFrom: '2026-12-01', startTo: '2026-12-07' }, {})).rejects.toThrow(
      'Tracker worklog search 422',
    );
  });
});
