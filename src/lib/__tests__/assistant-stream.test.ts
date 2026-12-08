import {
  applyToolCallFragments,
  parseToolCallArgs,
  splitSseData,
  toolCallsFromAccumulator,
  truncateText,
  TToolCallFragment,
} from 'lib/assistant-stream';

describe('splitSseData', () => {
  it('extracts complete data payloads and keeps the remainder', () => {
    const buffer = 'data: {"a":1}\n\ndata: {"b":2}\ndata: {"c":';
    const { payloads, rest } = splitSseData(buffer);
    expect(payloads).toEqual(['{"a":1}', '{"b":2}']);
    expect(rest).toBe('data: {"c":');
  });

  it('skips [DONE] markers and non-data lines', () => {
    const { payloads } = splitSseData('event: message\ndata: [DONE]\ndata: {"x":1}\n\n');
    expect(payloads).toEqual(['{"x":1}']);
  });
});

describe('applyToolCallFragments', () => {
  it('accumulates streamed argument fragments by index', () => {
    const acc = new Map();
    applyToolCallFragments(acc, [
      { index: 0, id: 'call-1', function: { name: 'create_worklog', arguments: '{"issue":' } },
      { index: 0, function: { arguments: '"TREK-1"}' } },
    ]);
    const calls = toolCallsFromAccumulator(acc);
    expect(calls).toEqual([{ id: 'call-1', name: 'create_worklog', argsString: '{"issue":"TREK-1"}' }]);
  });

  it('keeps parallel tool calls independent', () => {
    const acc = new Map();
    applyToolCallFragments(acc, [
      { index: 0, id: 'a', function: { name: 'get_issue', arguments: '{}' } },
      { index: 1, id: 'b', function: { name: 'find_user', arguments: '{"query":"ivan"}' } },
    ]);
    expect(toolCallsFromAccumulator(acc)).toHaveLength(2);
  });

  it('synthesizes unique ids for fragments the backend sent without one', () => {
    const acc = new Map();
    applyToolCallFragments(acc, [
      { index: 0, function: { name: 'get_issue', arguments: '{}' } },
      { index: 1, function: { name: 'find_user', arguments: '{}' } },
    ]);
    const calls = toolCallsFromAccumulator(acc);
    expect(new Set(calls.map((c) => c.id)).size).toBe(2);
    expect(calls.every((c) => c.id.length > 0)).toBe(true);
    // stream order is preserved by fragment index
    expect(calls.map((c) => c.name)).toEqual(['get_issue', 'find_user']);
  });

  it('ignores empty and malformed fragments', () => {
    const acc = new Map();
    applyToolCallFragments(acc, undefined);
    applyToolCallFragments(acc, [{ foo: 'bar' } as unknown as TToolCallFragment]);
    expect(toolCallsFromAccumulator(acc)).toEqual([]);
  });
});

describe('truncateText', () => {
  it('returns the text untouched when short', () => {
    expect(truncateText('short', 10)).toBe('short');
  });

  it('cuts long text and reports the remainder', () => {
    const result = truncateText('x'.repeat(30), 10);
    expect(result.startsWith('x'.repeat(10))).toBe(true);
    expect(result).toContain('(truncated 20 chars)');
  });
});

describe('parseToolCallArgs', () => {
  it('parses valid JSON objects', () => {
    expect(parseToolCallArgs('{"issue":"TREK-1"}')).toEqual({ issue: 'TREK-1' });
  });

  it('falls back to an empty object for empty input', () => {
    expect(parseToolCallArgs('')).toEqual({});
    expect(parseToolCallArgs('   ')).toEqual({});
  });

  it('throws on invalid JSON', () => {
    expect(() => parseToolCallArgs('{broken')).toThrow();
  });
});
