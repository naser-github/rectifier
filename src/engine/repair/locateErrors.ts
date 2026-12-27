/**
 * Finds where a document is broken, for the error list. It walks the same token
 * pass as the repair, so an error is only called repairable when a repair rule
 * really takes it. It builds no candidate.
 */
import type { Lexeme, LexemeList, LexemeProblem } from "./lexemes";
import { isAdjacentLastValue, isUnstructuredPair } from "./rules";
import type { Fix, FixList, State } from "./scan";
import { createScan, isTouchingValue, readLexemes } from "./scan";
import { isQuoteMark } from "./textBounds";
import { iterateRepairTokens } from "./tokenizer";

export type RepairableProblem =
  | "adjacent-values"
  | "missing-colon"
  | "missing-comma"
  | "single-quotes"
  | "trailing-comma"
  | "unclosed-array"
  | "unclosed-object";

export type ManualProblem =
  | LexemeProblem
  | "array-not-closed"
  | "colon-expected"
  | "comma-expected"
  | "comment"
  | "content-after-end"
  | "extra-comma"
  | "key-expected"
  | "missing-name-quote"
  | "object-not-closed"
  | "unclosed-comment"
  | "unquoted-name"
  | "value-expected"
  | "wrong-colon"
  | "wrong-comma";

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
    | { readonly isRepairable: true; readonly problem: RepairableProblem }
    | { readonly isRepairable: false; readonly problem: ManualProblem }
  );

export const locateJsonErrors = (input: string): readonly LocatedError[] => {
  const comments: { readonly problem: ManualProblem; readonly offset: number }[] = [];
  const tokens = iterateRepairTokens(input, (offset, isClosed) => {
    comments.push({ offset, problem: isClosed ? "comment" : "unclosed-comment" });
  });
  const lexemes = readLexemes(input, tokens, true);
  const errors: LocatedError[] = [];

  /** Past this offset the structure is unknown. */
  const brokenAt = isUnstructuredPair(lexemes)
    ? reportPair(lexemes, errors)
    : walk(input, lexemes, errors);

  if (comments.length === 0) return errors;

  for (const { offset, problem } of comments) {
    errors.push({
      isCertain: offset <= brokenAt,
      isRepairable: false,
      offset,
      problem,
    });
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
  offset,
  problem,
});

/** Lists the broken values from `start` up to `end`, once the walk has ended. */
const reportBrokenValues = (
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
    const problem = lexeme.problem ?? (isSeparator ? "bad-character" : undefined);
    if (problem !== undefined) {
      errors.push({
        ...manualError(problem, lexeme.startOffset, wordRange(lexeme)),
        isCertain,
      });
    }
  }
};

const reportPair = (lexemes: LexemeList, errors: LocatedError[]): number => {
  reportBrokenValues(lexemes, 0, true, errors, 1);
  errors.push(repairableError("adjacent-values", lexemes.get(1)?.startOffset ?? 0));
  reportBrokenValues(lexemes, 1, true, errors);
  return Number.POSITIVE_INFINITY;
};

/** Returns the offset where the structure breaks, or Infinity. */
const walk = (input: string, lexemes: LexemeList, errors: LocatedError[]): number => {
  const scan = createScan(input, lexemes);
  let state: State = scan.start;
  let hasManual = false;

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
    const before = state.paths[0] ?? null;
    const added: Fix[] = [];
    for (
      let node: FixList | null = next.paths[0] ?? null;
      node !== null && node !== before;
      node = node.previous
    ) {
      added.unshift(node.fix);
    }

    for (const [position, fix] of added.entries()) {
      const lexeme = lexemes.get(index);
      const previous = lexemes.get(index - 1);
      if (fix.ruleId === "trailing-comma") {
        repairable("trailing-comma", fix.startOffset);
      } else if (fix.ruleId === "single-quote-delimiters") {
        // One error for the two quotes of one string.
        if (added[position - 1]?.ruleId !== "single-quote-delimiters") {
          repairable("single-quotes", fix.startOffset);
        }
      } else if (
        (fix.ruleId === "missing-comma" || fix.ruleId === "missing-colon") &&
        // Next to a broken value the place of a separator is a guess.
        lexeme?.problem === undefined &&
        previous?.problem === undefined
      ) {
        repairable(
          fix.ruleId,
          lexeme?.startOffset ?? fix.startOffset,
          fix.ruleId === "missing-colon" ? nameRange(previous) : undefined,
        );
      }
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
    reportBrokenValues(lexemes, index + 1, false, errors);
    return offset;
  };

  for (let index = 0; index < lexemes.length; index += 1) {
    const lexeme = lexemes.get(index);
    if (lexeme === undefined) break;
    const { problem, startOffset } = lexeme;

    const quoteProblem = missingNameQuote(input, lexemes, index, state);
    if (quoteProblem !== null) {
      return breakAt(index, quoteProblem.problem, startOffset, quoteProblem.shown);
    }

    const next = scan.step(state, index);
    if (next !== null) {
      reportFixes(next, index);
      if (problem !== undefined) manual(problem, startOffset, wordRange(lexeme));
      if (lexeme.isEndUnknown) {
        reportBrokenValues(lexemes, index + 1, false, errors);
        return startOffset;
      }
      // An unclosed string takes the rest of the input, closers included.
      if (problem === "unclosed-string") return Number.POSITIVE_INFINITY;
      state = next;
      continue;
    }

    const { expect, stack } = state;
    const isValueExpected = expect === "value" || expect === "first-item";
    const isKeyExpected = expect === "key" || expect === "first-key";
    const nextKind = lexemes.kindAt(index + 1);

    if (lexeme.kind === "=" && expect === "colon") {
      manual("wrong-colon", startOffset);
      state = { ...state, expect: "value" };
      continue;
    }
    if (lexeme.kind === ";" && expect === "after-value" && stack.opener !== null) {
      // In front of a closing bracket or the end a comma would be wrong as well.
      if (nextKind === undefined || nextKind === "}" || nextKind === "]") {
        manual("bad-character", startOffset);
      } else {
        manual("wrong-comma", startOffset);
        state = { ...state, expect: stack.opener === "{" ? "key" : "value" };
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

    if (!hasManual && index === lexemes.length - 2 && isAdjacentLastValue(lexemes)) {
      repairable("adjacent-values", startOffset);
      reportBrokenValues(lexemes, index, true, errors);
      return Number.POSITIVE_INFINITY;
    }

    // Where the structure breaks, a broken value itself says more.
    if (problem !== undefined) {
      return breakAt(index, problem, startOffset, wordRange(lexeme));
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
    if (hasManual) manual(`${problem}-not-closed`, input.length);
    else repairable(`unclosed-${problem}`, input.length);
  }

  return Number.POSITIVE_INFINITY;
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
