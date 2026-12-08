import { composeAbortSignals } from 'shared/lib/abort';

describe('composeAbortSignals', () => {
  it('aborts when any source signal aborts', () => {
    const a = new AbortController();
    const b = new AbortController();
    const composed = composeAbortSignals([a.signal, b.signal]);
    expect(composed.aborted).toBe(false);
    b.abort();
    expect(composed.aborted).toBe(true);
  });

  it('is already aborted when a source signal was aborted before composition', () => {
    const a = new AbortController();
    a.abort();
    const composed = composeAbortSignals([a.signal, new AbortController().signal]);
    expect(composed.aborted).toBe(true);
  });

  it('aborts on the first of several later aborts and stays settled', () => {
    const a = new AbortController();
    const b = new AbortController();
    const composed = composeAbortSignals([a.signal, b.signal]);
    a.abort();
    expect(composed.aborted).toBe(true);
    expect(() => b.abort()).not.toThrow();
  });
});
