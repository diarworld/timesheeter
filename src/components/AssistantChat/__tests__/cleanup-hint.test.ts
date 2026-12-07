import {
  HINT_MIN_MESSAGES,
  HINT_REPEAT_EVERY,
  loadHintedAtCount,
  resetHintedAtCount,
  saveHintedAtCount,
  shouldShowCleanupHint,
} from 'components/AssistantChat/cleanup-hint';

describe('shouldShowCleanupHint', () => {
  it('is silent below the minimum message count', () => {
    expect(shouldShowCleanupHint(0, 0)).toBe(false);
    expect(shouldShowCleanupHint(HINT_MIN_MESSAGES - 1, 0)).toBe(false);
  });

  it('shows at the threshold and repeats every HINT_REPEAT_EVERY messages', () => {
    expect(shouldShowCleanupHint(HINT_MIN_MESSAGES, 0)).toBe(true);
    // dismissed at 20: silent until 20 + 10
    expect(shouldShowCleanupHint(29, 20)).toBe(false);
    expect(shouldShowCleanupHint(30, 20)).toBe(true);
  });

  it('stays silent right after a dismissal', () => {
    expect(shouldShowCleanupHint(HINT_MIN_MESSAGES, HINT_MIN_MESSAGES)).toBe(false);
    expect(shouldShowCleanupHint(HINT_MIN_MESSAGES + HINT_REPEAT_EVERY - 1, HINT_MIN_MESSAGES)).toBe(false);
    expect(shouldShowCleanupHint(HINT_MIN_MESSAGES + HINT_REPEAT_EVERY, HINT_MIN_MESSAGES)).toBe(true);
  });

  it('exposes the persistence helpers with 0 fallback', () => {
    expect(loadHintedAtCount()).toBe(0);
    saveHintedAtCount(24);
    expect(loadHintedAtCount()).toBe(24);
    resetHintedAtCount();
    expect(loadHintedAtCount()).toBe(0);
  });
});
