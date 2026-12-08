/**
 * Combines several abort signals into one. `AbortSignal.any` is used when
 * available (Node 20.3+); on older runtimes aborts are relayed manually so
 * the composed signal never silently loses its timeout component.
 */
export function composeAbortSignals(signals: ReadonlyArray<AbortSignal>): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([...signals]);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}
