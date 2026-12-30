/**
 * Finds where a document is broken, for the error list. It walks the same token
 * pass as the repair, so an error is only called repairable when a repair rule
 * really takes it. It builds no candidate.
 */
import type { Doubt, Fix, Path, State } from "./grammar";
import { createGrammar, isValueStart } from "./grammar";
import type { Lexeme, LexemeList, LexemeProblem } from "./lexemes";
import type { AssumedInput } from "./likelySearch";
import type { RepairOutlook } from "./repairOutlook";
import { createRepairOutlook } from "./repairOutlook";
import { isAdjacentLastValue, isUnstructuredPair } from "./rules";
import { isPlainLexeme, isTouchingValue, readLexemes } from "./scan";
import { isQuoteMark } from "./textBounds";
import { iterateRepairTokens } from "./tokenizer";

/** The problems of a value that no repair takes in any place. */
type BrokenProblem = Exclude<
  LexemeProblem,
  "control-character" | "number-form" | "python-word" | "unclear-text" | "unquoted-name"
>;

export type RepairableProblem =
  | "adjacent-values"
  | "control-character"
  | "byte-order-mark"
  | "code-fence"
  | "comment"
  /** Where the second document starts. */
  | "documents-to-array"
  /** One comma too many behind a property. In a list an item may be lost there. */
  | "extra-comma"
  | "final-semicolon"
  /** In a closed text, which becomes one text with its line breaks. */
  | "line-break-in-text"
  | "missing-colon"
  | "missing-comma"
  /** A text that ends at the end of its line. */
  | "missing-line-quote"
  /** A name that ends in front of its colon. */
  | "missing-name-quote"
  /** At the first name. */
  | "missing-outer-braces"
  | "non-breaking-space"
  | "number-form"
  /** Curly quotes or backticks around a text that a repair takes. */
  | "other-quote"
  | "plain-property-word"
  | "python-word"
  | "single-quotes"
  | "trailing-comma"
  | "unclosed-array"
  /** In front of the closer of an outer container. */
  | "unclosed-inner-array"
  | "unclosed-inner-object"
  | "unclosed-object"
  | "unquoted-name"
  | "wrong-colon"
  | "wrong-comma";

type InTextProblem = Extract<Doubt, `${string}-in-text`>;

export type ManualProblem =
  | BrokenProblem
  | "adjacent-values"
  | "array-not-closed"
  | "colon-expected"
  | "comma-expected"
  /** What is missing may stand just inside the quotes of the text beside it. */
  | InTextProblem
  | "content-after-end"
  | "extra-comma"
  | "key-expected"
  | "missing-name-quote"
  | "mixed-separators"
  | "object-not-closed"
  /** Not in the place of a value. */
  | "python-word"
  | "unclear-comma"
  | "unclear-space"
  | "unclosed-comment"
  | "unquoted-name"
  | "value-expected"
  /** In front of something that is not a complete property. */
  | "wrong-comma";

/** A repair of these rests on an assumption. */
const LIKELY_PROBLEMS: ReadonlySet<RepairableProblem> = new Set([
  "comment",
  "documents-to-array",
  "line-break-in-text",
  "missing-line-quote",
  "missing-name-quote",
  "missing-outer-braces",
  "python-word",
]);

/** The name or word that a message shows. A range, because errors can be many. */
interface ShownRange {
  readonly shownStart?: number;
  readonly shownEnd?: number;
}

export type LocatedError = ShownRange & {
  readonly offset: number;
  /** False when the error may only follow from an earlier one. */
  readonly isCertain: boolean;
} & (
    | {
        readonly isRepairable: true;
        /** Only a likely repair takes it. */
        readonly isLikely?: true;
        readonly problem: RepairableProblem;
      }
    | {
        readonly isRepairable: false;
        /** One with a repair when the input has a meaning that cannot be offered. */
        readonly problem: ManualProblem | RepairableProblem;
      }
  );

/** `outlook` is the one of the same input, when it is known already. */
export const locateJsonErrors = (
  input: string,
  outlook: RepairOutlook = createRepairOutlook(input),
): readonly LocatedError[] => {
  const verdict = outlook.verdict();
  if (verdict.kind === "plain-property-words") {
    return verdict.words.map(
      ({ endOffset, startOffset }): LocatedError => ({
        isCertain: true,
        isLikely: true,
        isRepairable: true,
        offset: startOffset,
        problem: "plain-property-word",
        shownEnd: endOffset,
        shownStart: startOffset,
      }),
    );
  }
  if (verdict.kind === "likely" && readsTextAnew(verdict.assumed)) {
    return listAssumedErrors(input, verdict.assumed);
  }

  const errors = locateErrorsAsItIs(input);
  // No error stands in the way of Repair JSON then, but the choice of a meaning does,
  // and the user can only make it by hand.
  return verdict.kind === "blocked" && errors.every(({ isRepairable }) => isRepairable)
    ? errors.map((error): LocatedError => ({ ...error, isRepairable: false }))
    : errors;
};

/**
 * The same for an input with too many errors to look for them in it. Null when no
 * likely repair ends a text in another place.
 */
export const locateErrorsOverLimit = (
  input: string,
  outlook: RepairOutlook,
): readonly LocatedError[] | null => {
  const verdict = outlook.verdict();
  return verdict.kind === "likely" && readsTextAnew(verdict.assumed)
    ? listAssumedErrors(input, verdict.assumed)
    : null;
};

/**
 * Whether the reading ends a text in another place, takes its line breaks, or adds
 * what stands around all values.
 */
const readsTextAnew = ({ reading: { assumptions } }: AssumedInput): boolean =>
  assumptions.some(({ kind }) => kind !== "comment" && kind !== "python-word");

/**
 * Behind a text that ends in another place the input itself cannot be read, but the
 * assumed one can, so every error is listed.
 */
const listAssumedErrors = (
  input: string,
  found: AssumedInput,
): readonly LocatedError[] => {
  const offsetOf = createOffsetFinder(found);
  const left = found.isStrictJson ? [] : locateErrorsAsItIs(found.assumedText);
  const errors = left.map(
    (error): LocatedError => ({
      ...error,
      offset: offsetOf(error.offset),
      ...(error.shownStart !== undefined && {
        shownStart: offsetOf(error.shownStart),
      }),
      ...(error.shownEnd !== undefined && { shownEnd: offsetOf(error.shownEnd) }),
    }),
  );
  for (const error of assumptionErrors(input, found)) errors.push(error);
  return errors.sort((first, second) => first.offset - second.offset);
};

/** What the reading assumes, and the quotes and characters that it changes for that. */
const assumptionErrors = (
  input: string,
  { reading: { assumptions, edits } }: AssumedInput,
): readonly LocatedError[] => {
  const errors: LocatedError[] = [];
  let index = 0;
  for (const { endOffset, kind, startOffset } of assumptions) {
    // These two hold the whole input, with all other assumptions and edits.
    if (kind === "missing-outer-braces") {
      errors.push(repairableError(kind, startOffset));
      continue;
    }
    if (kind === "documents-to-array") {
      const comma = edits.find(({ kinds }, at) => at > 0 && kinds[0] === kind);
      const second = /\S/gu;
      second.lastIndex = comma?.startOffset ?? startOffset;
      errors.push(repairableError(kind, second.exec(input)?.index ?? startOffset));
      continue;
    }

    let hasControl = false;
    for (let edit = edits[index]; edit !== undefined; edit = edits[index]) {
      if (edit.startOffset > endOffset) break;
      if (edit.startOffset === endOffset && edit.type !== "insert") break;
      if (edit.kinds[0] === "control-character") hasControl = true;
      index += 1;
    }

    switch (kind) {
      case "comment":
        errors.push(repairableError(kind, startOffset));
        break;
      case "python-word":
        errors.push(
          repairableError(kind, startOffset, {
            shownEnd: endOffset,
            shownStart: startOffset,
          }),
        );
        break;
      case "line-break-in-text":
      case "missing-line-quote":
      case "missing-name-quote": {
        const quote = input[startOffset];
        if (quote === "'") errors.push(repairableError("single-quotes", startOffset));
        else if (quote !== '"')
          errors.push(repairableError("other-quote", startOffset));
        if (hasControl) errors.push(repairableError("control-character", startOffset));
        errors.push(
          repairableError(
            kind,
            startOffset,
            kind === "missing-name-quote"
              ? { shownEnd: endOffset, shownStart: startOffset + 1 }
              : {},
          ),
        );
        break;
      }
    }
  }
  return errors;
};

/** Gives the place in the input of an offset in the assumed text. */
const createOffsetFinder = ({
  reading: { edits },
}: AssumedInput): ((offset: number) => number) => {
  /** Where each edit ends in the assumed text, and the shift behind it. */
  const ends = new Uint32Array(edits.length);
  const shifts = new Int32Array(edits.length);
  let shift = 0;
  edits.forEach(({ endOffset, replacement, startOffset }, index) => {
    ends[index] = startOffset + shift + replacement.length;
    shift += replacement.length - (endOffset - startOffset);
    shifts[index] = shift;
  });

  return (offset) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((ends[middle] ?? 0) <= offset) low = middle + 1;
      else high = middle;
    }
    return offset - (shifts[low - 1] ?? 0);
  };
};

const locateErrorsAsItIs = (input: string): readonly LocatedError[] => {
  const comments: LocatedError[] = [];
  const tokens = iterateRepairTokens(input, (offset, _end, isClosed) => {
    comments.push(
      isClosed
        ? repairableError("comment", offset)
        : manualError("unclosed-comment", offset),
    );
  });
  const lexemes = readLexemes(input, tokens, true);
  const errors: LocatedError[] = [];
  // It may hide a closer, so no repair adds one beside it.
  const canAddClosers = comments.length === 0;

  /** Past this offset the structure is unknown. */
  const brokenAt = isUnstructuredPair(lexemes)
    ? reportPair(input, lexemes, canAddClosers, errors)
    : walk(input, lexemes, canAddClosers, errors);

  if (comments.length + lexemes.outerParts.length === 0) return errors;

  for (const { isClear, kind, startOffset } of lexemes.outerParts) {
    const isCertain = startOffset <= brokenAt;
    errors.push(
      isClear
        ? { ...repairableError(kind, startOffset), isCertain }
        : { ...manualError("unclear-space", startOffset), isCertain },
    );
  }
  for (const comment of comments) {
    errors.push(
      comment.offset <= brokenAt ? comment : { ...comment, isCertain: false },
    );
  }
  return errors.sort((first, second) => first.offset - second.offset);
};

const manualError = (
  problem: ManualProblem,
  offset: number,
  shown: ShownRange = {},
): LocatedError => ({
  ...shown,
  isCertain: true,
  isRepairable: false,
  offset,
  problem,
});

const repairableError = (
  problem: RepairableProblem,
  offset: number,
  shown: ShownRange = {},
): LocatedError => ({
  ...shown,
  isCertain: true,
  isRepairable: true,
  ...(LIKELY_PROBLEMS.has(problem) && { isLikely: true }),
  offset,
  problem,
});

/**
 * What has a repair does not break the value. A bare name is only a broken word
 * for all who do not know that it stands in the place of a name.
 */
const problemOf = (lexeme: Lexeme | undefined): BrokenProblem | undefined => {
  switch (lexeme?.problem) {
    case "control-character":
    case "number-form":
    case "python-word":
    case "unclear-text":
      return undefined;
    case "unquoted-name":
      return "bad-word";
    default:
      return lexeme?.problem;
  }
};

// One list for all: a document can have a million values without a problem.
const NO_PROBLEMS: readonly RepairableProblem[] = [];

const NUMBER_FORM: readonly RepairableProblem[] = ["number-form"];
const PYTHON_WORD: readonly RepairableProblem[] = ["python-word"];

/** What a repair changes in this number or word, or in this text and its quotes. */
const formProblems = (input: string, lexeme: Lexeme): readonly RepairableProblem[] => {
  if (lexeme.problem === "number-form") return NUMBER_FORM;
  if (lexeme.problem === "python-word") return PYTHON_WORD;
  if (!lexeme.isString || lexeme.problem === "other-quote") return NO_PROBLEMS;
  const problems: RepairableProblem[] = [];
  if (lexeme.isSingleQuoted) problems.push("single-quotes");
  else if (input[lexeme.startOffset] !== '"') problems.push("other-quote");
  if (lexeme.problem === "control-character") problems.push("control-character");
  return problems;
};

/** Lists the broken values from `start` up to `end`, once the walk has ended. */
const reportBrokenValues = (
  input: string,
  lexemes: LexemeList,
  start: number,
  isCertain: boolean,
  errors: LocatedError[],
  end = lexemes.length,
): void => {
  for (let index = start; index < end; index += 1) {
    const lexeme = lexemes.get(index);
    if (lexeme === undefined) break;
    const isSeparator = lexeme.kind === "=" || lexeme.kind === ";";
    reportForms(input, lexeme, isCertain, errors);
    const problem = problemOf(lexeme) ?? (isSeparator ? "bad-character" : undefined);
    if (problem !== undefined) {
      errors.push({
        ...manualError(problem, lexeme.startOffset, wordRange(lexeme)),
        isCertain,
      });
    }
  }
};

/** For a value that the walk did not read. Its single quotes are not listed. */
const reportForms = (
  input: string,
  lexeme: Lexeme,
  isCertain: boolean,
  errors: LocatedError[],
): void => {
  for (const problem of formProblems(input, lexeme)) {
    if (problem === "single-quotes") continue;
    errors.push({
      ...repairableError(problem, lexeme.startOffset, shownRange(problem, lexeme)),
      isCertain,
    });
  }
};

const reportPair = (
  input: string,
  lexemes: LexemeList,
  canAddClosers: boolean,
  errors: LocatedError[],
): number => {
  const offset = lexemes.get(1)?.startOffset ?? 0;
  const report = canAddClosers ? repairableError : manualError;
  reportBrokenValues(input, lexemes, 0, true, errors, 1);
  errors.push(report("adjacent-values", offset));
  reportBrokenValues(input, lexemes, 1, true, errors);
  return Number.POSITIVE_INFINITY;
};

/** Returns the offset where the structure breaks, or Infinity. */
const walk = (
  input: string,
  lexemes: LexemeList,
  canAddClosers: boolean,
  errors: LocatedError[],
): number => {
  const grammar = createGrammar(input, lexemes);
  let state: State = grammar.start;
  let hasManual = false;
  let hasFixes = false;

  const manual = (problem: ManualProblem, offset: number, shown?: ShownRange): void => {
    errors.push(manualError(problem, offset, shown));
  };
  const repairable = (
    problem: RepairableProblem,
    offset: number,
    shown?: ShownRange,
  ): void => {
    errors.push(repairableError(problem, offset, shown));
  };

  const reportFixes = (next: State, index: number): void => {
    const lexeme = lexemes.get(index);
    const previous = lexemes.get(index - 1);
    for (const fix of newFixes(next)) {
      hasFixes = true;
      switch (fix.ruleId) {
        case "missing-comma":
        case "missing-colon":
          // Next to a broken value the place of a separator is a guess.
          if (problemOf(lexeme) === undefined && problemOf(previous) === undefined) {
            repairable(
              fix.ruleId,
              lexeme?.startOffset ?? fix.startOffset,
              fix.ruleId === "missing-colon" ? nameRange(previous) : undefined,
            );
          }
          break;
        case "missing-inner-delimiter": {
          const offset = lexeme?.startOffset ?? fix.startOffset;
          const kind = state.stack.opener === "{" ? "object" : "array";
          if (canAddClosers) repairable(`unclosed-inner-${kind}`, offset);
          else manual(`${kind}-not-closed`, offset);
          break;
        }
        case "missing-closing-delimiter":
          break;
        default:
          repairable(fix.ruleId, fix.startOffset);
      }
    }

    if (lexeme === undefined) return;
    for (const problem of formProblems(input, lexeme)) {
      repairable(problem, lexeme.startOffset, shownRange(problem, lexeme));
    }
  };

  /** Reports the lexeme that breaks the structure. The rest is uncertain. */
  const breakAt = (
    index: number,
    problem: ManualProblem,
    offset: number,
    shown?: ShownRange,
  ): number => {
    manual(problem, offset, shown);
    const lexeme = lexemes.get(index);
    // The word itself is the error then, and is not listed twice.
    if (lexeme !== undefined && problem !== "python-word") {
      reportForms(input, lexeme, false, errors);
    }
    reportBrokenValues(input, lexemes, index + 1, false, errors);
    return offset;
  };

  /** The state behind a lexeme that is JSON already and needs no fix, or null. */
  const passPlain = (index: number): State | null => {
    if (!isPlainLexeme(input, lexemes, index)) return null;
    // Only such a text can be a name that runs on into its value.
    if (lexemes.isStringAt(index) && lexemes.kindAt(index + 1) === "value") return null;
    const next = grammar.step(state, index);
    return next?.paths === state.paths && next.doubt === null ? next : null;
  };

  for (let index = 0; index < lexemes.length; index += 1) {
    index = grammar.skipItems(state, index);
    if (index === lexemes.length) break;
    const passed = passPlain(index);
    if (passed !== null) {
      state = passed;
      continue;
    }
    const lexeme = lexemes.get(index);
    if (lexeme === undefined) break;
    const { startOffset } = lexeme;
    const problem = problemOf(lexeme);

    const quoteProblem = missingNameQuote(input, lexemes, index, state);
    if (quoteProblem !== null) {
      return breakAt(index, quoteProblem.problem, startOffset, quoteProblem.shown);
    }

    const next = grammar.step(state, index);
    if (next !== null && next.doubt !== "unclear") {
      if (next.doubt === "two-separators") {
        manual("mixed-separators", startOffset);
        hasManual = true;
      }
      if (next.doubt === "beside-number") {
        manual("unclear-comma", startOffset);
        hasManual = true;
      }
      if (isInTextProblem(next.doubt)) {
        manual(next.doubt, startOffset);
        hasManual = true;
      }
      reportFixes(next, index);
      if (lexeme.problem === "unquoted-name" && next.expect === "colon") {
        // Behind a semicolon it may be code, and no repair takes it.
        const report = lexemes.kindAt(index - 1) === ";" ? manual : repairable;
        report("unquoted-name", startOffset, wordRange(lexeme));
      } else if (problem !== undefined) {
        manual(problem, startOffset, wordRange(lexeme));
      }
      if (lexeme.isEndUnknown) {
        reportBrokenValues(input, lexemes, index + 1, false, errors);
        return startOffset;
      }
      // An unclosed string takes the rest of the input, closers included.
      if (problem === "unclosed-string") return Number.POSITIVE_INFINITY;
      // A reported fix is not needed again, and there can be a million of them.
      state =
        next.paths === state.paths
          ? next
          : { ...next, doubt: null, paths: grammar.start.paths };
      continue;
    }

    const { expect, stack } = state;
    const isValueExpected = expect === "value" || expect === "first-item";
    const isKeyExpected = expect === "key" || expect === "first-key";
    const nextKind = lexemes.kindAt(index + 1);

    if (lexeme.kind === ";" && expect === "after-value" && stack.opener !== null) {
      hasManual = true;
      if (isValueStart(nextKind)) {
        manual("wrong-comma", startOffset);
        state = { ...state, expect: stack.opener === "{" ? "key" : "value" };
      } else {
        // In front of a closer, a separator or the end a comma is wrong as well.
        manual("bad-character", startOffset);
      }
      continue;
    }

    if (isUnquotedName(lexemes, index, state)) {
      manual("unquoted-name", startOffset, wordRange(lexeme));
      state = { ...state, expect: "colon" };
      continue;
    }

    // A comma too many, or a value left out, does not hide what follows.
    if (lexeme.kind === "," && (isValueExpected || isKeyExpected)) {
      manual("extra-comma", startOffset);
      hasManual = true;
      continue;
    }
    if (expect === "value" && (lexeme.kind === "}" || lexeme.kind === ",")) {
      manual("value-expected", startOffset);
      hasManual = true;
      state = { ...state, expect: "after-value" };
      index -= 1;
      continue;
    }

    if (!hasManual && isAdjacentLastValue(lexemes, { hasFixes, stoppedAt: index })) {
      const report = canAddClosers ? repairable : manual;
      report("adjacent-values", startOffset);
      reportBrokenValues(input, lexemes, index, true, errors);
      return Number.POSITIVE_INFINITY;
    }

    // Where the structure breaks, a broken value itself says more.
    const ownProblem = lexeme.problem === "python-word" ? lexeme.problem : problem;
    if (ownProblem !== undefined) {
      return breakAt(index, ownProblem, startOffset, wordRange(lexeme));
    }
    if (lexeme.kind === "=" || lexeme.kind === ";") {
      return breakAt(index, "bad-character", startOffset);
    }
    return breakAt(
      index,
      breakProblem(state),
      startOffset,
      expect === "colon" ? nameRange(lexemes.get(index - 1)) : undefined,
    );
  }

  if (state.expect !== "after-value") {
    manual(
      breakProblem(state),
      input.length,
      state.expect === "colon" ? nameRange(lexemes.get(lexemes.length - 1)) : undefined,
    );
    return input.length;
  }

  if (state.stack.depth > 0) {
    const problem = state.stack.opener === "{" ? "object" : "array";
    // A repair closes them only when nothing else is in the way.
    const { doubt } = grammar.finish(state);
    if (isInTextProblem(doubt)) manual(doubt, input.length);
    else if (hasManual || !canAddClosers) manual(`${problem}-not-closed`, input.length);
    else repairable(`unclosed-${problem}`, input.length);
  }

  return Number.POSITIVE_INFINITY;
};

const isInTextProblem = (doubt: Doubt | null): doubt is InTextProblem =>
  doubt === "closer-in-text" || doubt === "colon-in-text" || doubt === "comma-in-text";

/** The state before the step kept no fixes, so all of them are new. */
const newFixes = ({ paths }: State): readonly Fix[] => {
  const fixes: Fix[] = [];
  let node: Path = paths === "many" ? null : (paths[0] ?? null);
  for (; node !== null; node = node.previous) fixes.push(node.fix);
  return fixes.reverse();
};

const breakProblem = ({ expect, stack }: State): ManualProblem => {
  if (expect === "colon") return "colon-expected";
  if (expect === "key" || expect === "first-key") return "key-expected";
  if (expect !== "after-value") return "value-expected";
  if (stack.opener === null) return "content-after-end";
  return "comma-expected";
};

const wordRange = ({ endOffset, startOffset }: Lexeme): ShownRange => ({
  shownEnd: endOffset,
  shownStart: startOffset,
});

/** Only the message for a word names it. */
const shownRange = (problem: RepairableProblem, lexeme: Lexeme): ShownRange =>
  problem === "python-word" ? wordRange(lexeme) : {};

/** The name of a property without its quotes. */
const nameRange = (key: Lexeme | undefined): ShownRange => {
  if (key === undefined) return {};
  return key.isString
    ? { shownEnd: key.endOffset - 1, shownStart: key.startOffset + 1 }
    : wordRange(key);
};

/** In an object a property can also start where its comma is missing. */
const isNamePlace = ({ expect, stack }: State): boolean =>
  expect === "key" ||
  expect === "first-key" ||
  (expect === "after-value" && stack.opener === "{");

/** A word in the place of a property name, with its colon. */
const isUnquotedName = (lexemes: LexemeList, index: number, state: State): boolean => {
  const lexeme = lexemes.get(index);
  const separator = lexemes.kindAt(index + 1);
  return (
    isNamePlace(state) &&
    lexeme?.kind === "value" &&
    !lexeme.isString &&
    !lexeme.isEndUnknown &&
    !isTouchingValue(lexemes.get(index - 1), lexeme.startOffset) &&
    (separator === ":" || separator === "=")
  );
};

/**
 * A property such as `"name: "John"`: the quote that should open the value ends
 * the name, and the value touches it. No repair rule takes two touching values.
 */
const missingNameQuote = (
  input: string,
  lexemes: LexemeList,
  index: number,
  state: State,
): { readonly problem: ManualProblem; readonly shown: ShownRange } | null => {
  const key = lexemes.get(index);
  if (
    !isNamePlace(state) ||
    key?.kind !== "value" ||
    !key.isString ||
    key.isEndUnknown ||
    // Then its opening quote may be the closing one of that value.
    isTouchingValue(lexemes.get(index - 1), key.startOffset) ||
    lexemes.kindAt(index + 1) !== "value" ||
    !isTouchingValue(key, lexemes.get(index + 1)?.startOffset ?? -1)
  ) {
    return null;
  }

  const start = key.startOffset + 1;
  const colon = endBeforeSpaces(input, key.endOffset - 1) - 1;
  const end = endBeforeQuote(input, endBeforeSpaces(input, colon));
  if (input[colon] !== ":" || end <= start) return null;

  const hasLineBreak = /[\n\r]/u.test(input.slice(start, end));
  return {
    problem: hasLineBreak ? "missing-line-quote" : "missing-name-quote",
    shown: { shownEnd: end, shownStart: start },
  };
};

/** In `{'a": "b"}` the name has a closing quote, only of the wrong kind. */
const endBeforeQuote = (input: string, end: number): number => {
  const last = input[end - 1];
  if (last !== '"' && last !== "'" && !isQuoteMark(last)) return end;
  return input[end - 2] === "\\" ? end - 2 : end - 1;
};

const endBeforeSpaces = (input: string, end: number): number => {
  let offset = end;
  while (input[offset - 1] === " " || input[offset - 1] === "\t") offset -= 1;
  return offset;
};
