import { extractMcpData, getAllowedToolSchemas, resetTrackerToolsCache, TToolSchema } from 'lib/tracker-mcp';

const SSE_RESPONSE = [
  'event: message',
  'data: {"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"get_issue","description":"d","inputSchema":{"type":"object"}}]}}',
  '',
  '',
].join('\n');

describe('extractMcpData', () => {
  it('parses an SSE data payload', () => {
    const payload = extractMcpData(SSE_RESPONSE);
    expect(payload?.result?.tools?.[0]?.name).toBe('get_issue');
  });

  it('parses a plain JSON body', () => {
    const payload = extractMcpData('{"jsonrpc":"2.0","result":{"ok":true}}');
    expect(payload?.result).toEqual({ ok: true });
  });

  it('returns null for unparsable input', () => {
    expect(extractMcpData('garbage without data lines')).toBeNull();
    expect(extractMcpData('')).toBeNull();
  });
});

describe('getAllowedToolSchemas', () => {
  const tools: TToolSchema[] = [
    { name: 'search_issues', description: 'a', inputSchema: {} },
    { name: 'create_worklog', description: 'b', inputSchema: {} },
    { name: 'bulk_update', description: 'mass op', inputSchema: {} },
    { name: 'delete_entity', description: 'destructive', inputSchema: {} },
    { name: 'list_queues', description: 'c', inputSchema: {} },
  ];

  it('keeps only the allowlisted tools', () => {
    const allowed = getAllowedToolSchemas(tools);
    expect(allowed.map((t) => t.name)).toEqual(['search_issues', 'create_worklog', 'list_queues']);
  });
});

describe('callTrackerTool', () => {
  afterEach(() => {
    resetTrackerToolsCache();
    jest.restoreAllMocks();
  });

  it('posts tools/call with auth headers and flattens text content', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: () =>
        Promise.resolve(
          'data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"created TREK-1"}],"isError":false}}',
        ),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { callTrackerTool } = await import('lib/tracker-mcp');
    const result = await callTrackerTool('create_issue', { queue: 'TREK', summary: 's' }, { Authorization: 'OAuth t' });

    expect(result).toEqual({ text: 'created TREK-1', isError: false });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/mcp');
    expect(init.headers.Accept).toBe('application/json, text/event-stream');
    expect(init.headers.Authorization).toBe('OAuth t');
    const body = JSON.parse(init.body);
    expect(body.method).toBe('tools/call');
    expect(body.params).toEqual({ name: 'create_issue', arguments: { queue: 'TREK', summary: 's' } });
  });

  it('propagates jsonrpc errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve('data: {"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"boom"}}'),
    }) as unknown as typeof fetch;

    const { callTrackerTool } = await import('lib/tracker-mcp');
    await expect(callTrackerTool('get_issue', {}, {})).rejects.toThrow('boom');
  });

  it('surfaces tool-level isError without throwing', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: () =>
        Promise.resolve(
          'data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"not found"}],"isError":true}}',
        ),
    }) as unknown as typeof fetch;

    const { callTrackerTool } = await import('lib/tracker-mcp');
    const result = await callTrackerTool('get_issue', { key: 'NOPE-1' }, {});
    expect(result.isError).toBe(true);
    expect(result.text).toBe('not found');
  });
});
