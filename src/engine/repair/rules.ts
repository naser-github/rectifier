/** Turns the fixes of one token pass into unverified repair candidates. */
import type {
  FormChangeKind,
  OuterChangeKind,
  SyntaxEdit,
  SyntaxEditKind,
  TextChangeKind,
} from "../../domain/repair";
import type { ShownText } from "./choiceLabels";
import { labelChoices } from "./choiceLabels";
import type { Fix, ScanRuleId } from "./grammar";
import { isValueStart } from "./grammar";
import type { Lexeme, LexemeList } from "./lexemes";
import { toJsonNumber } from "./looseForms";
import type { PlainStop } from "./meanings";
import {
  canBeGuessed,
  findFirstFix,
  findMeanings,
  hasDoubtfulMeaning,
  isClosed,
  scanPlain,
} from "./meanings";
import type { UnclearTexts } from "./scan";
import { isPlainLexeme, readLexemes } from "./scan";
import { endsInTextBefore, firstInText, lastInText } from "./textEdges";
import { readText } from "./textChanges";
import type { RepairTokens } from "./tokenizer";
import { iterateRepairTokens } from "./tokenizer";

/** They do not depend on the structure around them. */
type LocalRuleId = FormChangeKind | OuterChangeKind | TextChangeKind;

export type SyntaxRepairRuleId = LocalRuleId | ScanRuleId;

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
  "byte-order-mark": ["byte-order-mark"],
  "code-fence": ["code-fence"],
  "control-character": ["control-character"],
  "escaped-single-quote": ["escaped-single-quote"],
  "extra-comma": ["extra-comma"],
  "final-semicolon": ["final-semicolon"],
  "missing-closing-delimiter": ["missing-closing-delimiter"],
  "missing-colon": ["missing-colon"],
  "missing-comma": ["missing-comma"],
  "missing-inner-delimiter": ["missing-inner-delimiter"],
  "non-breaking-space": ["non-breaking-space"],
  "number-form": ["number-form"],
  "other-quote-delimiters": ["other-quote-delimiters"],
  "single-quote-delimiters": ["single-quote-delimiters"],
  "trailing-comma": ["trailing-comma"],
  "unescaped-double-quote": ["unescaped-double-quote"],
  "unquoted-name": ["unquoted-name"],
  "wrong-colon": ["wrong-colon"],
  "wrong-comma": ["wrong-comma"],
} satisfies Record<SyntaxRepairRuleId, readonly SyntaxEditKind[]>;

const RULE_SUMMARIES = {
  "byte-order-mark": "Remove the invisible mark at the start of the file.",
  "code-fence": "Remove the Markdown lines around the JSON.",
  "control-character":
    "Write tabs and other control characters in text as JSON escapes.",
  "escaped-single-quote": "Write escaped single quotes in text as JSON does.",
  "extra-comma": "Remove the extra comma after a property.",
  "final-semicolon": "Remove the semicolon at the end.",
  "missing-closing-delimiter": "Insert the missing closing JSON delimiter.",
  "missing-colon": "Insert the missing colon between an object key and value.",
  "missing-comma": "Insert the missing comma between complete JSON values.",
  "missing-inner-delimiter":
    "Insert the missing closing delimiter in front of the outer one.",
  "non-breaking-space": "Replace non-breaking spaces with normal spaces.",
  "number-form": "Write numbers as JSON does. Every digit stays the same.",
  "other-quote-delimiters":
    "Replace curly quotes or backticks around text with JSON double quotes.",
  "single-quote-delimiters":
    "Replace single-quote string delimiters with JSON double quotes.",
  "trailing-comma": "Remove the trailing comma before a closing delimiter.",
  "unescaped-double-quote": "Escape the double quotes in text.",
  "unquoted-name": "Add double quotes around property names.",
  "wrong-colon": "Write a colon between a property name and its value.",
  "wrong-comma": "Write commas in place of semicolons.",
} satisfies Record<SyntaxRepairRuleId, string>;

export const createSyntaxRepairCandidates = (
  input: string,
  tokens: RepairTokens = iterateRepairTokens(input),
): readonly SyntaxRepairCandidate[] => {
  const search = searchSyntaxRepairs(input, tokens);
  return search.kind === "found" ? search.candidates : [];
};

export const searchSyntaxRepairs = (
  input: string,
  tokens: RepairTokens = iterateRepairTokens(input),
  /** Only for labels, when the user does not see this input itself. */
  shown: ShownText = { input, offsetOf: (offset) => offset },
  unclearTexts?: UnclearTexts,
): SyntaxRepairSearch => {
  const lexemes = readLexemes(input, tokens, false, unclearTexts);
  if (lexemes === null) return { kind: "none" };

  if (isUnstructuredPair(lexemes)) {
    if (isPairInDoubt(input, lexemes)) return { kind: "none" };
    return found(pairCandidates(lexemes, localRepairs(input, lexemes)));
  }

  const plain = scanPlain(input, lexemes);
  if (!plain.isFollowed) {
    return isAdjacentLastValue(lexemes, plain) && !isAdjacentInDoubt(input, lexemes)
      ? found(adjacentValueCandidates(lexemes, localRepairs(input, lexemes)))
      : { kind: "none" };
  }

  const meanings = findMeanings(input, lexemes, plain.state);
  if (meanings.kind !== "found") return meanings;

  const { paths } = meanings;
  const local = localRepairs(input, lexemes);
  const labels = paths.length > 1 ? labelChoices(shown, paths) : [];
  const [firstPath = []] = paths;
  const firstEdits = firstPath.map(toEdit);
  // Choices share most of their fixes, and there can be a million.
  const toEdits = (fixes: readonly Fix[]): readonly SyntaxEdit[] =>
    fixes.map(
      (fix, index) =>
        (fix === firstPath[index] ? firstEdits[index] : undefined) ?? toEdit(fix),
    );
  return found(
    paths
      .map((fixes, index) =>
        toCandidate(input, fixes, toEdits(fixes), local, labels[index]),
      )
      .filter(({ edits }) => edits.length > 0),
  );
};

/**
 * The rule for a name or a number in another form, for the quotes of a text, or for
 * the control characters in it. Null when it can stay as it is.
 */
const localRule = (
  input: string,
  lexeme: Lexeme,
): FormChangeKind | TextChangeKind | null => {
  const { problem } = lexeme;
  if (problem === "number-form" || problem === "unquoted-name") return problem;
  if (!lexeme.isString) return null;
  if (lexeme.isSingleQuoted) return "single-quote-delimiters";
  if (input[lexeme.startOffset] !== '"') return "other-quote-delimiters";
  return lexeme.problem === "control-character" ? "control-character" : null;
};

/** What does not depend on the structure, so it is the same for each meaning. */
interface LocalRepairs {
  readonly edits: readonly SyntaxEdit[];
  readonly rules: ReadonlySet<LocalRuleId>;
}

const localRepairs = (input: string, lexemes: LexemeList): LocalRepairs => {
  const edits: SyntaxEdit[] = [];
  const rules = new Set<LocalRuleId>();
  const add = (
    kind: LocalRuleId,
    startOffset: number,
    endOffset: number,
    replacement: string,
  ): void => {
    rules.add(kind);
    edits.push({
      endOffset,
      kinds: RULE_KINDS[kind],
      replacement,
      startOffset,
      type: replacement === "" ? "remove" : "replace",
    });
  };

  for (
    let index = lexemes.nextTextOrProblem(0);
    index < lexemes.length;
    index = lexemes.nextTextOrProblem(index + 1)
  ) {
    if (isPlainLexeme(input, lexemes, index)) continue;
    const lexeme = lexemes.get(index);
    const rule = lexeme === undefined ? null : localRule(input, lexeme);
    if (lexeme === undefined || rule === null) continue;

    const { endOffset, startOffset } = lexeme;
    if (rule === "number-form" || rule === "unquoted-name") {
      const source = input.slice(startOffset, endOffset);
      const isName = rule === "unquoted-name";
      add(rule, startOffset, endOffset, isName ? `"${source}"` : toJsonNumber(source));
      continue;
    }
    const hasOtherQuotes = rule !== "control-character";
    if (hasOtherQuotes) add(rule, startOffset, startOffset + 1, '"');
    readText(input, startOffset, endOffset, (kind, start, end, replacement) => {
      // A safe repair takes no text with a line break.
      if (kind !== "line-break-in-text") add(kind, start, end, replacement);
    });
    if (hasOtherQuotes) add(rule, endOffset - 1, endOffset, '"');
  }
  for (const { endOffset, kind, startOffset } of lexemes.outerParts) {
    add(kind, startOffset, endOffset, kind === "non-breaking-space" ? " " : "");
  }
  return { edits, rules };
};

/**
 * Whether every token of the input is one that a safe repair takes. Past the limit of
 * changes no more is known, so then no other reading is the only one.
 */
export const canReadAsItIs = (input: string): boolean =>
  readLexemes(input, iterateRepairTokens(input)) !== null;

/** What the grammar can make of an input, without building any candidate. */
export type RepairOutline =
  | {
      readonly kind: "repairable";
      /** The first rule in the text, or null when it needs none. */
      readonly ruleId: SyntaxRepairRuleId | null;
      /** The repair adds a closer or a whole container. */
      readonly addsClosers: boolean;
    }
  /** It has a meaning, but only with a guess, so no repair offers it. */
  | { readonly kind: "in-doubt" };

/**
 * Says whether a supported rule may apply. It is repairable for every input that the
 * full search can repair. Null when the input has no meaning at all.
 */
export const outlineRepair = (
  input: string,
  unclearTexts?: UnclearTexts,
): RepairOutline | null => {
  const lexemes = readLexemes(input, iterateRepairTokens(input), false, unclearTexts);
  if (lexemes === null) return null;
  if (isUnstructuredPair(lexemes)) {
    return isPairInDoubt(input, lexemes)
      ? { kind: "in-doubt" }
      : { addsClosers: true, kind: "repairable", ruleId: "missing-colon" };
  }

  const scan = scanPlain(input, lexemes);
  if (!scan.isFollowed) {
    const isAdjacent = isAdjacentLastValue(lexemes, scan);
    if (isAdjacent && isAdjacentInDoubt(input, lexemes)) return { kind: "in-doubt" };
    const ruleId = isAdjacent
      ? "missing-comma"
      : isLoneName(lexemes, scan)
        ? "single-quote-delimiters"
        : null;
    if (ruleId !== null) return { addsClosers: true, kind: "repairable", ruleId };
    return canBeGuessed(input, lexemes) ? { kind: "in-doubt" } : null;
  }
  // A list may have ended behind an unclear text, or its closer may stand in a text,
  // which only the branches show.
  if (
    !isClosed(scan.state) &&
    ((unclearTexts !== undefined && unclearTexts.length > 0) ||
      mayBeInTextOfBranch(input, lexemes)) &&
    hasDoubtfulMeaning(input, lexemes, scan.state)
  ) {
    return { kind: "in-doubt" };
  }
  return {
    addsClosers: !isClosed(scan.state),
    kind: "repairable",
    ruleId: firstRule(input, lexemes, findFirstFix(scan.state)),
  };
};

/** The rule that comes first in the text, but one around the values at once. */
const firstRule = (
  input: string,
  lexemes: LexemeList,
  fix: Fix | null,
): SyntaxRepairRuleId | null => {
  const [outerPart] = lexemes.outerParts;
  if (outerPart !== undefined) return outerPart.kind;
  for (
    let index = lexemes.nextTextOrProblem(0);
    index < lexemes.length;
    index = lexemes.nextTextOrProblem(index + 1)
  ) {
    if (fix && fix.startOffset <= lexemes.startAt(index)) break;
    if (isPlainLexeme(input, lexemes, index)) continue;
    const lexeme = lexemes.get(index);
    const rule = lexeme === undefined ? null : localRule(input, lexeme);
    if (rule !== null) return rule;
  }
  return fix?.ruleId ?? null;
};

/**
 * As in `{'jhon'}`. Only the user knows whether it is a name or a value, so the
 * rule may apply, and the full analysis explains why it does not.
 */
const isLoneName = (lexemes: LexemeList, { expect, stoppedAt }: PlainStop): boolean =>
  expect === "colon" &&
  lexemes.kindAt(stoppedAt) === "}" &&
  lexemes.get(stoppedAt - 1)?.isSingleQuoted === true;

const found = (candidates: readonly SyntaxRepairCandidate[]): SyntaxRepairSearch => ({
  candidates,
  kind: "found",
});

/**
 * Exactly a string and one more scalar, with no structure around them. `"a" +1` may
 * be a sum.
 */
export const isUnstructuredPair = (lexemes: LexemeList): boolean => {
  if (lexemes.length !== 2) return false;
  const first = lexemes.get(0);
  const second = lexemes.get(1);
  return (
    first?.kind === "value" &&
    first.isString &&
    second?.kind === "value" &&
    second.problem !== "number-form" &&
    first.endOffset < second.startOffset
  );
};

const pairCandidates = (
  lexemes: LexemeList,
  local: LocalRepairs,
): readonly SyntaxRepairCandidate[] => {
  const [first, second] = lastLexemes(lexemes, 2) as [Lexeme, Lexeme];
  const wrap = (
    kind: SyntaxEditKind,
    opener: string,
    separator: string,
    closer: string,
    summary: string,
    ruleId: SyntaxRepairRuleId,
  ): SyntaxRepairCandidate => ({
    edits: withLocal(
      [
        insertEdit(first.startOffset, opener, [kind]),
        insertEdit(first.endOffset, separator, [kind]),
        insertEdit(second.endOffset, closer, [kind]),
      ],
      local,
    ),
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

interface Insertion {
  /** Every character that a choice writes there. */
  readonly written: string;
  /** In front of this value, or behind it. */
  readonly before?: Lexeme;
  readonly behind?: Lexeme;
}

/** Whether a choice would write what a text beside it may hold already. */
const isInTextBeside = (input: string, insertions: readonly Insertion[]): boolean =>
  insertions.some(({ before, behind, written }) =>
    Array.from(written).some(
      (char) =>
        (before?.isString === true &&
          firstInText(input, before.startOffset) === char) ||
        (behind !== undefined && endsInTextBefore(input, behind.endOffset, char)),
    ),
  );

/** Of the two choices of a pair: which characters they need where. */
const isPairInDoubt = (input: string, lexemes: LexemeList): boolean => {
  const [first, second] = lastLexemes(lexemes, 2) as [Lexeme, Lexeme];
  return (
    hasUnclearText(lexemes, 2) ||
    isInTextBeside(input, [
      { before: first, written: "{[" },
      { before: second, behind: first, written: ":," },
      { behind: second, written: "}]" },
    ])
  );
};

/** The same for the two choices of `adjacentValueCandidates`. */
const isAdjacentInDoubt = (input: string, lexemes: LexemeList): boolean => {
  const [, first, second] = lastLexemes(lexemes, 4) as [Lexeme, Lexeme, Lexeme, Lexeme];
  return isInTextBeside(input, [
    { before: first, written: "[" },
    { before: second, behind: first, written: "}," },
    { behind: second, written: "]" },
  ]);
};

/** The edges that matter here: a repair adds an opener only around whole values. */
const isMissable = (char: string): boolean => char !== "" && ",:}]".includes(char);

/**
 * Whether a repair that puts a missing closer in another place could add something
 * beside a text that has it at its edge. Following all places takes long, so it is only
 * done for an input with such a text.
 */
const mayBeInTextOfBranch = (input: string, lexemes: LexemeList): boolean => {
  let isBeforeCloser = false;
  let hasTwoTogether = false;
  for (
    let index = lexemes.nextTextOrProblem(0);
    index < lexemes.length;
    index = lexemes.nextTextOrProblem(index + 1)
  ) {
    if (!lexemes.isStringAt(index)) continue;
    const before = lexemes.kindAt(index - 1);
    const isBehindValue = before === "value" || before === "}" || before === "]";
    if (isBehindValue && isMissable(firstInText(input, lexemes.startAt(index)))) {
      return true;
    }
    let next = lexemes.kindAt(index + 1);
    if (isValueStart(next)) hasTwoTogether = true;

    const last = lastInText(input, lexemes.endAt(index));
    if (!isMissable(last)) continue;
    if (isValueStart(next)) return true;
    if (last !== "}" && last !== "]") continue;
    // It may also stand behind other closers of its kind, or in front of a separator.
    for (let at = index + 1; next === last; next = lexemes.kindAt(at)) at += 1;
    if (next === "," || next === ";" || isValueStart(next)) return true;
    // Only a name without its colon can stand in a list and in an object.
    if (next !== ":" && next !== "=") isBeforeCloser = true;
  }
  return isBeforeCloser && hasTwoTogether;
};

/** Among the last ones. Two values without a structure prove nothing about it. */
const hasUnclearText = (lexemes: LexemeList, count: number): boolean =>
  lastLexemes(lexemes, count).some((lexeme) => lexeme?.problem === "unclear-text");

const lastLexemes = (
  lexemes: LexemeList,
  count: number,
): readonly (Lexeme | undefined)[] =>
  Array.from({ length: count }, (_, index) =>
    lexemes.get(lexemes.length - count + index),
  );

/**
 * An object that ends with `: value value}`. Its two meanings are not offered
 * together with a fix of the structure in front of it.
 */
export const isAdjacentLastValue = (
  lexemes: LexemeList,
  { hasFixes, stoppedAt }: Pick<PlainStop, "hasFixes" | "stoppedAt">,
): boolean => {
  const [colon, first, second, closer] = lastLexemes(lexemes, 4);
  return (
    !hasFixes &&
    // Everything in front of the second value can be read.
    stoppedAt === lexemes.length - 2 &&
    lexemes.kindAt(0) === "{" &&
    colon?.kind === ":" &&
    first?.kind === "value" &&
    second?.kind === "value" &&
    // `1 +2` may be a sum.
    first.problem !== "number-form" &&
    second.problem !== "number-form" &&
    !hasUnclearText(lexemes, 3) &&
    closer?.kind === "}" &&
    first.endOffset < second.startOffset
  );
};

const adjacentValueCandidates = (
  lexemes: LexemeList,
  local: LocalRepairs,
): readonly SyntaxRepairCandidate[] => {
  const [, first, second, closer] = lastLexemes(lexemes, 4) as [
    Lexeme,
    Lexeme,
    Lexeme,
    Lexeme,
  ];
  const candidate = (
    edits: readonly SyntaxEdit[],
    summary: string,
  ): SyntaxRepairCandidate => ({
    edits: withLocal(edits, local),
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
  /** The same fixes as edits. */
  fixEdits: readonly SyntaxEdit[],
  local: LocalRepairs,
  /** Only for one of several choices. */
  label: string | undefined,
): SyntaxRepairCandidate => {
  const edits = withLocal(fixEdits, local);
  const rules = new Set<SyntaxRepairRuleId>(local.rules);
  for (const fix of fixes) rules.add(fix.ruleId);
  const [onlyRule] = rules;
  const ruleId = rules.size === 1 && onlyRule !== undefined ? onlyRule : "combined";
  const summary =
    label ??
    (ruleId === "combined"
      ? `Make ${String(edits.length)} syntax change${edits.length === 1 ? "" : "s"}. No keys or values change.`
      : RULE_SUMMARIES[ruleId]);
  const isCut = fixes.some(
    (fix) =>
      fix.ruleId === "missing-closing-delimiter" && fix.startOffset === input.length,
  );

  return {
    edits,
    ruleId,
    summary,
    ...(isCut && { warning: "cut-file" as const }),
  };
};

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

/** A structure edit stands in front of the other edit at the same place. */
const withLocal = (
  structureEdits: readonly SyntaxEdit[],
  local: LocalRepairs,
): readonly SyntaxEdit[] => {
  const merged = mergeEdits(structureEdits);
  return local.edits.length === 0
    ? merged
    : [...merged, ...local.edits].sort(byStartOffset);
};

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
