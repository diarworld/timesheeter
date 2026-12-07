import { buildTopicGuardPayload, parseTopicGuardResponse, validateUserTopic } from 'lib/assistant-topic-guard';

describe('buildTopicGuardPayload', () => {
  it('keeps only the last few user/assistant messages', () => {
    const payload = buildTopicGuardPayload([
      { role: 'system', content: 'system must not leak into the guard' },
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'q3' },
      { role: 'tool', content: 'tool output' },
    ]);
    expect(payload.state.messages).toEqual([
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'q3' },
    ]);
  });

  it('caps each message length and passes the guard model', () => {
    const payload = buildTopicGuardPayload([{ role: 'user', content: 'x'.repeat(10_000) }]);
    expect(payload.state.messages[0].content.length).toBeLessThanOrEqual(1500);
    expect(payload.model).toBe('d3');
    expect(payload.questions.verdict.criteria).toHaveProperty('ok');
    expect(payload.questions.verdict.criteria).toHaveProperty('off_topic');
    expect(payload.questions.verdict.criteria).toHaveProperty('injection');
  });

  it('works with an empty history', () => {
    expect(buildTopicGuardPayload([]).state.messages).toEqual([]);
  });
});

describe('parseTopicGuardResponse', () => {
  it('reads the choice from the systemone answers envelope', () => {
    const probeShape = {
      id: 'decision-1',
      answers: { verdict: { type: 'choice', choice: 'injection', confidence: 0.98 } },
    };
    expect(parseTopicGuardResponse(probeShape)).toBe('injection');
    expect(parseTopicGuardResponse({ answers: { verdict: { choice: 'ok' } } })).toBe('ok');
    expect(parseTopicGuardResponse({ answers: { verdict: { choice: 'off_topic' } } })).toBe('off_topic');
  });

  it('returns null for anything unexpected (fail-open)', () => {
    expect(parseTopicGuardResponse(null)).toBeNull();
    expect(parseTopicGuardResponse({})).toBeNull();
    expect(parseTopicGuardResponse({ answers: {} })).toBeNull();
    expect(parseTopicGuardResponse({ answers: { verdict: { choice: 'nonsense' } } })).toBeNull();
    expect(parseTopicGuardResponse('garbage')).toBeNull();
  });
});

describe('validateUserTopic', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns null without an API key (guard disabled)', async () => {
    const prev = process.env.GPUSTACK_API_KEY;
    delete process.env.GPUSTACK_API_KEY;
    try {
      await expect(validateUserTopic([{ role: 'user', content: 'hi' }])).resolves.toBeNull();
    } finally {
      process.env.GPUSTACK_API_KEY = prev;
    }
  });

  it('returns null on a network error instead of throwing', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('endpoint down'));
    await expect(validateUserTopic([{ role: 'user', content: 'hi' }])).resolves.toBeNull();
  });

  it('returns null on a non-200 response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    await expect(validateUserTopic([{ role: 'user', content: 'hi' }])).resolves.toBeNull();
  });
});
