/**
 * Likely rules that exist only in tests. They show how a real rule plugs in, and
 * are much simpler than one: they find their places without reading the JSON.
 */
import type {
  RepairAssumption,
  RepairAssumptionKind,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../src/domain/repair";
import type { AssumptionCheck } from "../../src/engine/repair/assumptionChecks";
import type { LikelyReading } from "../../src/engine/repair/likelyReadings";

const WORDS: ReadonlyMap<string, string> = new Map([
  ["False", "false"],
  ["None", "null"],
  ["True", "true"],
]);

export const MADE_UP_CHECKS: Partial<Record<RepairAssumptionKind, AssumptionCheck>> = {
  comment: (text, { endOffset, startOffset }) => {
    const source = text.slice(startOffset, endOffset);
    return /^\/\*(?:(?!\*\/)[^])*\*\/$/u.test(source)
      ? { kind: null, written: " " }
      : null;
  },
  "line-break-in-text": (text, { endOffset, startOffset }) => {
    const source = text.slice(startOffset, endOffset);
    if (/^'[^\\]*\n(?:[^\\']|\\')*'$/u.test(source)) {
      const inner = source.slice(1, -1).replaceAll("\\'", "'");
      return { kind: "string", written: JSON.stringify(inner) };
    }
    return /^"[^"\\]*\n[^"\\]*"$/u.test(source)
      ? {
          kind: "string",
          written: source.replaceAll("\n", "\\n").replaceAll("\t", "\\t"),
        }
      : null;
  },
  "missing-line-quote": (text, { endOffset, startOffset }) => {
    const source = text.slice(startOffset, endOffset);
    return /^"[^"\n,]+$/u.test(source) && /^,?\n/u.test(text.slice(endOffset))
      ? { kind: "string", written: `${source}"` }
      : null;
  },
  "missing-name-quote": (text, { endOffset, startOffset }) => {
    const source = text.slice(startOffset, endOffset);
    return /^"\w+$/u.test(source) && text.charAt(endOffset) === ":"
      ? { kind: "string", written: `${source}"` }
      : null;
  },
  "python-word": (text, { endOffset, startOffset }) => {
    const written = WORDS.get(text.slice(startOffset, endOffset));
    return written === undefined ? null : { kind: "literal", written };
  },
};

export const change = (
  startOffset: number,
  endOffset: number,
  replacement: string,
  kind: SyntaxEditKind,
): SyntaxEdit => ({
  endOffset,
  kinds: [kind],
  replacement,
  startOffset,
  type:
    startOffset === endOffset ? "insert" : replacement === "" ? "remove" : "replace",
});

export const assume = (
  kind: RepairAssumptionKind,
  startOffset: number,
  endOffset: number,
): RepairAssumption => ({ endOffset, kind, startOffset });

/** Every Python word, comment and text without its end, all in one reading. */
export const findMadeUpReadings = (input: string): readonly LikelyReading[] => {
  const assumptions: RepairAssumption[] = [];
  const edits: SyntaxEdit[] = [];
  for (const match of input.matchAll(
    /\/\*.*?\*\/|\b(?:True|False|None)\b|"[^"\n,]+(?=,?\n)/gu,
  )) {
    const [source] = match;
    const start = match.index;
    const end = start + source.length;
    if (source.startsWith("/")) {
      assumptions.push(assume("comment", start, end));
      edits.push(change(start, end, " ", "comment"));
    } else if (source.startsWith('"')) {
      assumptions.push(assume("missing-line-quote", start, end));
      edits.push(change(end, end, '"', "missing-line-quote"));
    } else {
      assumptions.push(assume("python-word", start, end));
      edits.push(change(start, end, WORDS.get(source) ?? "", "python-word"));
    }
  }
  return assumptions.length === 0
    ? []
    : [{ assumptions, edits, label: "Read the unclear parts in the usual way" }];
};
