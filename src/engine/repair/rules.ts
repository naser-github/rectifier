/** Turns the fixes of one token pass into unverified repair candidates. */
import type { SyntaxEdit, SyntaxEditKind } from "../../domain/repair";
import type { Lexeme, LexemeList } from "./lexemes";
import type { Fix, SyntaxRepairRuleId } from "./scan";
import { findFirstFix, quoteFixes, readLexemes, scanRepairs } from "./scan";
import type { RepairToken } from "./tokenizer";
import { iterateRepairTokens } from "./tokenizer";

export type { SyntaxRepairRuleId } from "./scan";

export interface SyntaxRepairCandidate {
  readonly edits: readonly SyntaxEdit[];
  /** "combined" when more than one rule was needed. */
  readonly ruleId: SyntaxRepairRuleId | "combined";
  readonly summary: string;
  /** Closers were added at the end, so the input may be cut there. */
  readonly warning?: "cut-file";
}

export type SyntaxRepairSearch =
  | {
      readonly kind: "found";
      readonly candidates: readonly SyntaxRepairCandidate[];
    }
  | { readonly kind: "none" }
  | { readonly kind: "too-many" };

/** One list for each rule: a repair can have a million edits. */
const RULE_KINDS = {
  "missing-closing-delimiter": ["missing-closing-delimiter"],
  "missing-colon": ["missing-colon"],
  "missing-comma": ["missing-comma"],
  "single-quote-delimiters": ["single-quote-delimiters"],
  "trailing-comma": ["trailing-comma"],
} satisfies Record<SyntaxRepairRuleId, readonly SyntaxEditKind[]>;

const RULE_SUMMARIES = {
  "missing-closing-delimiter": "Insert the missing closing JSON delimiter.",
  "missing-colon": "Insert the missing colon between an object key and value.",
  "missing-comma": "Insert the missing comma between complete JSON values.",
  "single-quote-delimiters":
    "Replace single-quote string delimiters with JSON double quotes.",
  "trailing-comma": "Remove the trailing comma before a closing delimiter.",
} satisfies Record<SyntaxRepairRuleId, string>;

export const createSyntaxRepairCandidates = (
  input: string,
  tokens: Iterable<RepairToken> = iterateRepairTokens(input),
): readonly SyntaxRepairCandidate[] => {
  const search = searchSyntaxRepairs(input, tokens);
  return search.kind === "found" ? search.candidates : [];
};

export const searchSyntaxRepairs = (
  input: string,
  tokens: Iterable<RepairToken> = iterateRepairTokens(input),
): SyntaxRepairSearch => {
  const lexemes = readLexemes(input, tokens);
  if (lexemes === null) return { kind: "none" };

  if (isUnstructuredPair(lexemes)) return found(pairCandidates(lexemes));

  const scan = scanRepairs(input, lexemes);
  if (scan.kind === "too-many") return scan;
  if (scan.kind === "none") {
    return isAdjacentLastValue(lexemes)
      ? found(adjacentValueCandidates(lexemes))
      : scan;
  }

  const hasChoice = scan.paths.length > 1;
  return found(
    scan.paths
      .filter((fixes) => fixes.length > 0)
      .map((fixes) => toCandidate(input, fixes, hasChoice)),
  );
};

/**
 * Says whether a supported rule may apply, without building any candidate. It
 * answers yes for every input that the full search can repair.
 */
export const findRepairRule = (input: string): SyntaxRepairRuleId | null => {
  const lexemes = readLexemes(input, iterateRepairTokens(input));
  if (lexemes === null) return null;
  if (isUnstructuredPair(lexemes)) return "missing-colon";

  const first = findFirstFix(input, lexemes);
  if (first !== null) return first.ruleId;
  if (isAdjacentLastValue(lexemes)) return "missing-comma";

  for (let index = 0; index < lexemes.length; index += 1) {
    if (lexemes.get(index)?.isSingleQuoted) return "single-quote-delimiters";
  }
  return null;
};

const found = (candidates: readonly SyntaxRepairCandidate[]): SyntaxRepairSearch => ({
  candidates,
  kind: "found",
});

/** Exactly a string and one more scalar, with no structure around them. */
export const isUnstructuredPair = (lexemes: LexemeList): boolean => {
  if (lexemes.length !== 2) return false;
  const first = lexemes.get(0);
  const second = lexemes.get(1);
  return (
    first?.kind === "value" &&
    first.isString &&
    second?.kind === "value" &&
    first.endOffset < second.startOffset
  );
};

const pairCandidates = (lexemes: LexemeList): readonly SyntaxRepairCandidate[] => {
  const [first, second] = lastLexemes(lexemes, 2) as [Lexeme, Lexeme];
  const wrap = (
    kind: SyntaxEditKind,
    opener: string,
    separator: string,
    closer: string,
    summary: string,
    ruleId: SyntaxRepairRuleId,
  ): SyntaxRepairCandidate => ({
    edits: mergeEdits([
      insertEdit(first.startOffset, opener, [kind]),
      ...quoteFixes(first).map(toEdit),
      insertEdit(first.endOffset, separator, [kind]),
      ...quoteFixes(second).map(toEdit),
      insertEdit(second.endOffset, closer, [kind]),
    ]),
    ruleId,
    summary,
  });

  return [
    wrap(
      "pair-to-object",
      "{",
      ":",
      "}",
      "Make an object: the first string is the key.",
      "missing-colon",
    ),
    wrap(
      "pair-to-array",
      "[",
      ",",
      "]",
      "Make an array with both values.",
      "missing-comma",
    ),
  ];
};

const lastLexemes = (
  lexemes: LexemeList,
  count: number,
): readonly (Lexeme | undefined)[] =>
  Array.from({ length: count }, (_, index) =>
    lexemes.get(lexemes.length - count + index),
  );

/** An object that ends with `: value value}`. */
export const isAdjacentLastValue = (lexemes: LexemeList): boolean => {
  const [colon, first, second, closer] = lastLexemes(lexemes, 4);
  return (
    lexemes.kindAt(0) === "{" &&
    colon?.kind === ":" &&
    first?.kind === "value" &&
    second?.kind === "value" &&
    closer?.kind === "}" &&
    first.endOffset < second.startOffset
  );
};

const adjacentValueCandidates = (
  lexemes: LexemeList,
): readonly SyntaxRepairCandidate[] => {
  const [, first, second, closer] = lastLexemes(lexemes, 4) as [
    Lexeme,
    Lexeme,
    Lexeme,
    Lexeme,
  ];
  const quotes: SyntaxEdit[] = [];
  for (let index = 0; index < lexemes.length; index += 1) {
    const lexeme = lexemes.get(index);
    if (lexeme?.isSingleQuoted) quotes.push(...quoteFixes(lexeme).map(toEdit));
  }
  const candidate = (
    edits: readonly SyntaxEdit[],
    summary: string,
  ): SyntaxRepairCandidate => ({
    edits: mergeEdits([...edits, ...quotes].sort(byStartOffset)),
    ruleId: "combined",
    summary,
  });

  return [
    candidate(
      [
        insertEdit(first.startOffset, "[", ["last-values-to-array"]),
        insertEdit(first.endOffset, ",", ["last-values-to-array"]),
        insertEdit(second.endOffset, "]", ["last-values-to-array"]),
      ],
      "Treat adjacent values as an array value for the existing key.",
    ),
    candidate(
      [
        insertEdit(0, "[", ["object-and-value-to-array"]),
        insertEdit(first.endOffset, "},", ["object-and-value-to-array"]),
        {
          endOffset: closer.endOffset,
          kinds: ["object-and-value-to-array"],
          replacement: "]",
          startOffset: closer.startOffset,
          type: "replace",
        },
      ],
      "Treat the object and adjacent value as separate array items.",
    ),
  ];
};

const toCandidate = (
  input: string,
  fixes: readonly Fix[],
  hasChoice: boolean,
): SyntaxRepairCandidate => {
  const rules = new Set(fixes.map((fix) => fix.ruleId));
  const [onlyRule] = rules;
  const ruleId = rules.size === 1 && onlyRule !== undefined ? onlyRule : "combined";
  const summary = hasChoice
    ? describeClosers(input, fixes)
    : ruleId === "combined"
      ? `Fix ${String(fixes.length)} syntax errors. No keys or values change.`
      : RULE_SUMMARIES[ruleId];
  const isCut = fixes.some(
    (fix) =>
      fix.ruleId === "missing-closing-delimiter" && fix.startOffset === input.length,
  );

  return {
    edits: mergeEdits(fixes.map(toEdit)),
    ruleId,
    summary,
    ...(isCut && { warning: "cut-file" as const }),
  };
};

/** Choices differ only in where the missing closers go. */
const describeClosers = (input: string, fixes: readonly Fix[]): string =>
  fixes
    .filter((fix) => fix.ruleId === "missing-closing-delimiter")
    .map((fix) => {
      if (fix.startOffset === input.length) {
        return `Add ${fix.replacement} at the end.`;
      }
      const lines = input.slice(0, fix.startOffset).split(/\r\n|\r|\n/u);
      const column = (lines.at(-1)?.length ?? 0) + 1;
      return `Add ${fix.replacement} at line ${String(lines.length)}, column ${String(column)}.`;
    })
    .join(" ");

const toEdit = ({ endOffset, replacement, ruleId, startOffset }: Fix): SyntaxEdit => ({
  endOffset,
  kinds: RULE_KINDS[ruleId],
  replacement,
  startOffset,
  type:
    startOffset === endOffset ? "insert" : replacement === "" ? "remove" : "replace",
});

const insertEdit = (
  offset: number,
  replacement: string,
  kinds: readonly SyntaxEditKind[],
): SyntaxEdit => ({
  endOffset: offset,
  kinds,
  replacement,
  startOffset: offset,
  type: "insert",
});

const byStartOffset = (first: SyntaxEdit, second: SyntaxEdit): number =>
  first.startOffset - second.startOffset;

/** Joins two insertions at one place, such as a closer and a missing comma. */
const mergeEdits = (edits: readonly SyntaxEdit[]): readonly SyntaxEdit[] => {
  const merged: SyntaxEdit[] = [];
  for (const edit of edits) {
    const last = merged.at(-1);
    if (
      last?.type === "insert" &&
      edit.type === "insert" &&
      last.startOffset === edit.startOffset
    ) {
      merged[merged.length - 1] = insertEdit(
        edit.startOffset,
        last.replacement + edit.replacement,
        [...last.kinds, ...edit.kinds],
      );
    } else {
      merged.push(edit);
    }
  }
  return merged;
};
