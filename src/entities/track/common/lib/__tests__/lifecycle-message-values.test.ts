import { TIssueLifecycle } from 'entities/issue/common/model/types';
import { getLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';

const makeLifecycle = (overrides: Partial<TIssueLifecycle> = {}): TIssueLifecycle => ({
  createdAt: '2025-01-10T08:00:00.000+0000',
  statusKey: 'closed',
  statusStartTime: '2025-01-10T10:00:00.000+0000',
  ...overrides,
});

describe('getLifecycleMessageValues', () => {
  it('formats lifecycle instants in the requested timezone', () => {
    expect(getLifecycleMessageValues(makeLifecycle(), 0)).toEqual({
      createdAt: '10.01.2025 08:00',
      statusStartTime: '10.01.2025 10:00',
    });

    expect(getLifecycleMessageValues(makeLifecycle(), 180)).toEqual({
      createdAt: '10.01.2025 11:00',
      statusStartTime: '10.01.2025 13:00',
    });
  });

  it('normalizes tracker timestamps with a no-colon offset', () => {
    expect(getLifecycleMessageValues(makeLifecycle({ createdAt: '2025-01-10T08:00:00.000+0300' }), 180)).toEqual({
      createdAt: '10.01.2025 08:00',
      statusStartTime: '10.01.2025 13:00',
    });
  });

  it('omits statusStartTime when the lifecycle has none', () => {
    expect(getLifecycleMessageValues(makeLifecycle({ statusStartTime: null }), 0)).toEqual({
      createdAt: '10.01.2025 08:00',
      statusStartTime: undefined,
    });
  });

  it('falls back to the raw string when the instant cannot be parsed', () => {
    expect(getLifecycleMessageValues(makeLifecycle({ createdAt: 'not-a-date' }), 0)).toEqual({
      createdAt: 'not-a-date',
      statusStartTime: '10.01.2025 10:00',
    });
  });
});
