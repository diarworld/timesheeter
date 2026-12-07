export const HISTORY_HINT_STORAGE_KEY = 'timesheeter.assistant.chat.hintAt';
/** Show the cleanup reminder once the conversation reaches this many messages. */
export const HINT_MIN_MESSAGES = 20;
/** After a dismissal, remind again this many messages later. */
export const HINT_REPEAT_EVERY = 10;

/**
 * The whole history is resent to the model on every request, and stale
 * answers from other topics pattern-match over fresh data (observed live).
 * Remind the user to start a fresh topic once the context grows.
 */
export const shouldShowCleanupHint = (messageCount: number, hintedAtCount: number): boolean =>
  messageCount >= HINT_MIN_MESSAGES && messageCount - hintedAtCount >= HINT_REPEAT_EVERY;

export const loadHintedAtCount = (): number => {
  try {
    return Number(localStorage.getItem(HISTORY_HINT_STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
};

export const saveHintedAtCount = (count: number): void => {
  try {
    localStorage.setItem(HISTORY_HINT_STORAGE_KEY, String(count));
  } catch {
    // Ignore quota errors: the reminder is best-effort.
  }
};

export const resetHintedAtCount = (): void => {
  try {
    localStorage.removeItem(HISTORY_HINT_STORAGE_KEY);
  } catch {
    // Ignore quota errors: the reminder is best-effort.
  }
};
