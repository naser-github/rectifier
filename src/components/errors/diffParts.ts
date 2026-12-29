/**
 * Splits a repair into the parts around its changes, for display. Only the
 * shown text is copied, so the size of the document does not matter.
 */
import type { SyntaxEdit } from "../../domain/repair";
import { isLineBreakEnd } from "../../lib/position";

export interface DiffSegment {
  readonly kind: "text" | "del" | "ins" | "insert-here" | "removed-here";
  readonly text: string;
  /** It belongs to the place that the user asked for. */
  readonly isFocused?: true;
}

export type DiffPart =
  | {
      readonly kind: "change";
      readonly original: readonly DiffSegment[];
      readonly result: readonly DiffSegment[];
    }
  | { readonly kind: "gap"; readonly label: string };

export interface Diff {
  readonly parts: readonly DiffPart[];
  readonly hiddenChanges: number;
}

export interface DiffLimits {
  /** Lines of context before and after a change. */
  readonly lines: number;
  /** Most characters of context before and after a change. */
  readonly context: number;
  /** Most characters one pane may render. */
  readonly pane: number;
}

export const PANE_LIMITS: DiffLimits = { lines: 3, context: 200, pane: 20_000 };

/** Rendered size allowed for a gap row, and for a screen reader label. */
const GAP_COST = 50;
const LABEL_COST = 13;

/** A repair gives its edits in order already, and there can be a million. */
export const sortEdits = (edits: readonly SyntaxEdit[]): readonly SyntaxEdit[] => {
  let end = 0;
  const isSorted = edits.every(({ startOffset }) => {
    const isBehind = startOffset >= end;
    end = startOffset;
    return isBehind;
  });
  return isSorted
    ? edits
    : [...edits].sort((first, second) => first.startOffset - second.startOffset);
};

const isLowSurrogate = (text: string, index: number): boolean => {
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
};

const contextStart = (text: string, at: number, limits: DiffLimits): number => {
  const floor = Math.max(0, at - limits.context);
  let breaks = 0;
  for (let index = at - 1; index >= floor; index -= 1) {
    if (isLineBreakEnd(text, index) && (breaks += 1) > limits.lines) return index + 1;
  }
  return isLowSurrogate(text, floor) ? floor + 1 : floor;
};

const contextEnd = (text: string, at: number, limits: DiffLimits): number => {
  const ceiling = Math.min(text.length, at + limits.context);
  let breaks = 0;
  for (let index = at; index < ceiling; index += 1) {
    if (isLineBreakEnd(text, index) && (breaks += 1) > limits.lines) return index + 1;
  }
  return isLowSurrogate(text, ceiling) ? ceiling + 1 : ceiling;
};

/** Line breaks in [from, to). Native search: a gap can be most of 10 MB. */
const countBreaks = (text: string, from: number, to: number): number => {
  let count = 0;
  for (const mark of ["\n", "\r"]) {
    let index = text.indexOf(mark, from);
    while (index !== -1 && index < to) {
      if (isLineBreakEnd(text, index)) count += 1;
      index = text.indexOf(mark, index + 1);
    }
  }
  return count;
};

const gapLabel = (
  text: string,
  from: number,
  to: number,
  hiddenChanges = 0,
): string => {
  let lines = countBreaks(text, from, to);
  // The last line of the document has no break of its own.
  if (lines > 0 && to === text.length && !isLineBreakEnd(text, to - 1)) lines += 1;
  const [count, unit] = lines > 0 ? [lines, "line"] : [to - from, "character"];
  const size = `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
  return hiddenChanges === 0
    ? `… ${size} unchanged …`
    : `… ${size} with ${String(hiddenChanges)} more change${hiddenChanges === 1 ? "" : "s"} …`;
};

const SHOWN_SPACES: Readonly<Record<string, string>> = {
  "\t": "⇥",
  " ": "␠",
  "\u00a0": "⍽",
  "\ufeff": "[BOM]",
};

/**
 * A symbol for one of these says little in a sentence. A map, because the texts
 * come from the user, and an object also finds `constructor`.
 */
export const CHARACTER_NAMES: ReadonlyMap<string, string> = new Map([
  [" ", "a space"],
  ["\u00a0", "a non-breaking space"],
  ["\ufeff", "a byte order mark"],
]);

/** Makes changed spaces, tabs, line breaks and invisible marks visible. */
export const showWhitespace = (text: string): string =>
  text.replace(/\r\n|[\r\n\t \u00a0\ufeff]/g, (found) => SHOWN_SPACES[found] ?? "↵\n");

interface Range {
  readonly start: number;
  end: number;
  readonly edits: SyntaxEdit[];
}

type IsFocused = (edit: SyntaxEdit) => boolean;

const buildChange = (
  input: string,
  range: Range,
  limit: number,
  isFocused: IsFocused,
): DiffPart => {
  const original: DiffSegment[] = [];
  const result: DiffSegment[] = [];
  // Only a single huge change can reach this; context is bounded already.
  const changed = (text: string): string => {
    const shown = showWhitespace(text.slice(0, limit));
    return text.length > limit || shown.length > limit
      ? `${shown.slice(0, limit)}…`
      : shown;
  };
  const keep = (from: number, to: number): void => {
    if (to <= from) return;
    const segment: DiffSegment = { kind: "text", text: input.slice(from, to) };
    original.push(segment);
    result.push(segment);
  };

  let cursor = range.start;
  for (const edit of range.edits) {
    keep(cursor, edit.startOffset);
    const focus = isFocused(edit) ? ({ isFocused: true } as const) : {};
    if (edit.endOffset > edit.startOffset) {
      const removed = input.slice(edit.startOffset, edit.endOffset);
      original.push({ kind: "del", text: changed(removed), ...focus });
    } else {
      original.push({ kind: "insert-here", text: "", ...focus });
    }
    result.push(
      edit.replacement === ""
        ? { kind: "removed-here", text: "", ...focus }
        : { kind: "ins", text: changed(edit.replacement), ...focus },
    );
    cursor = edit.endOffset;
  }
  keep(cursor, range.end);

  return { kind: "change", original, result };
};

/** The changes from this index on that fit in one pane, with their context. */
const chooseRanges = (
  input: string,
  sorted: readonly SyntaxEdit[],
  from: number,
  limits: DiffLimits,
): { readonly ranges: readonly Range[]; readonly end: number } => {
  const ranges: Range[] = [];
  let cost = 0;
  let next = from;

  for (let edit = sorted[next]; edit !== undefined; edit = sorted[next]) {
    const start = Math.max(
      contextStart(input, edit.startOffset, limits),
      // Context must not show a hidden change as if it were unchanged.
      ranges.length === 0 ? (sorted[from - 1]?.endOffset ?? 0) : 0,
    );
    const end = contextEnd(input, edit.endOffset, limits);
    const last = ranges.at(-1);
    const isMerged = last !== undefined && start <= last.end;
    const added =
      (isMerged ? Math.max(end - last.end, 0) : end - start + GAP_COST) +
      2 * edit.replacement.length +
      LABEL_COST;
    // The first change is always shown.
    if (last !== undefined && cost + added > limits.pane) break;
    cost += added;
    next += 1;
    if (isMerged) {
      last.end = Math.max(last.end, end);
      last.edits.push(edit);
    } else {
      ranges.push({ start, end, edits: [edit] });
    }
  }

  const final = ranges.at(-1);
  const hidden = sorted[next];
  if (hidden !== undefined && final !== undefined) {
    final.end = Math.min(final.end, hidden.startOffset);
  }
  return { end: next, ranges };
};

/**
 * With `isFocused` the first focused change is always shown. When there is no
 * room for it behind the first changes, the diff starts there.
 */
export const buildDiff = (
  input: string,
  edits: readonly SyntaxEdit[],
  limits: DiffLimits = PANE_LIMITS,
  isFocused: IsFocused = () => false,
): Diff => {
  const sorted = sortEdits(edits);
  const focus = sorted.findIndex(isFocused);
  let first = 0;
  let { end, ranges } = chooseRanges(input, sorted, first, limits);
  if (focus >= end) {
    first = focus;
    ({ end, ranges } = chooseRanges(input, sorted, first, limits));
  }

  const parts: DiffPart[] = [];
  let cursor = 0;
  for (const range of ranges) {
    const hidden = cursor === 0 ? first : 0;
    if (range.start > cursor || hidden > 0) {
      parts.push({ kind: "gap", label: gapLabel(input, cursor, range.start, hidden) });
    }
    parts.push(buildChange(input, range, Math.floor(limits.pane / 4), isFocused));
    cursor = range.end;
  }
  if (end === sorted.length && cursor < input.length) {
    parts.push({ kind: "gap", label: gapLabel(input, cursor, input.length) });
  }

  return { parts, hiddenChanges: sorted.length - (end - first) };
};
