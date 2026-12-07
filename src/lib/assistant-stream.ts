/**
 * Pure helpers for the assistant streaming pipeline (see pages/api/assistant/chat.ts).
 * Kept framework-free so they are trivially unit-testable.
 */

export type TToolCallAccumulated = {
  id: string;
  name: string;
  argsString: string;
};

/** Splits an SSE buffer into complete `data:` payloads and the remainder. */
export function splitSseData(buffer: string): { payloads: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  const payloads: string[] = [];
  for (const line of parts) {
    if (line.startsWith('data:')) {
      const data = line.slice(5).trim();
      if (data && data !== '[DONE]') payloads.push(data);
    }
  }
  return { payloads, rest };
}

export type TToolCallFragment = {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
};

export type TToolCallFragmentAcc = Map<number, TToolCallAccumulated>;

/**
 * Merges OpenAI-style tool_call delta fragments (partial id/name/arguments)
 * into the accumulator keyed by the fragment index.
 */
export function applyToolCallFragments(acc: TToolCallFragmentAcc, fragments: TToolCallFragment[] | undefined): void {
  if (!Array.isArray(fragments)) return;
  for (const fragment of fragments) {
    if (typeof fragment?.index !== 'number') continue;
    const current = acc.get(fragment.index) ?? { id: '', name: '', argsString: '' };
    if (typeof fragment.id === 'string') current.id = fragment.id;
    const fn = fragment.function;
    if (fn) {
      if (typeof fn.name === 'string') current.name = fn.name;
      if (typeof fn.arguments === 'string') current.argsString += fn.arguments;
    }
    acc.set(fragment.index, current);
  }
}

export function toolCallsFromAccumulator(acc: TToolCallFragmentAcc): TToolCallAccumulated[] {
  return [...acc.values()].filter((item) => item.name !== '').sort((a, b) => Number(a.id > b.id) - Number(a.id < b.id));
}

/** Truncates long text, marking the cut. */
export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…(truncated ${text.length - maxChars} chars)`;
}

/** Safely parses tool call arguments, falling back to an empty object. */
export function parseToolCallArgs(argsString: string): Record<string, unknown> {
  if (!argsString.trim()) return {};
  try {
    const parsed = JSON.parse(argsString);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Invalid tool arguments JSON: ${argsString.slice(0, 200)}`);
  }
}
