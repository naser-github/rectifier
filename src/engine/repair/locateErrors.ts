/**
 * Finds where a document is broken, for the error list. It walks the same token
 * pass as the repair, so an error is only called repairable when a repair rule
 * really takes it. It builds no candidate.
 */
import { isAdjacentLastValue, isUnstructuredPair } from "./rules";
import type { Fix, FixList, Lexeme, LexemeProblem, State } from "./scan";
import { createScan, readLexemes } from "./scan";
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
  | "object-not-closed"
  | "unclosed-comment"
  | "value-expected";

export type LocatedError = {
  readonly offset: number;
  /** False when the error may only follow from an earlier one. */
  readonly isCertain: boolean;
} & (
  | { readonly isRepairable: true; readonly problem: RepairableProblem }
  | { readonly isRepairable: false; readonly problem: ManualProblem }
);

// Strings come first, so "//" inside one is never read as a comment.
const STRING_OR_COMMENT =
  /"(?:[^"\\\n\r]+|\\[^])*"?|'(?:[^'\\\n\r]+|\\[^])*'?|\/\/[^\n\r]*|\/\*[^]*?(?:\*\/|$)/gu;

/** Replaces comments with spaces, so that every other offset stays. */
const blankComments = (
  input: string,
  report: (problem: ManualProblem, offset: number) => void,
): string =>
  input.includes("/")
    ? input.replace(STRING_OR_COMMENT, (match: string, offset: number) => {
        if (!match.startsWith("/")) return match;
        const isOpen =
          match.startsWith("/*") && (match.length < 4 || !match.endsWith("*/"));
        report(isOpen ? "unclosed-comment" : "comment", offset);
        return match.replace(/[^\n\r]/gu, " ");
      })
    : input;

export const locateJsonErrors = (input: string): readonly LocatedError[] => {
  const errors: LocatedError[] = [];
  const manual = (problem: ManualProblem, offset: number, isCertain = true) => {
    errors.push({ isCertain, isRepairable: false, offset, problem });
  };
  const repairable = (problem: RepairableProblem, offset: number) => {
    errors.push({ isCertain: true, isRepairable: true, offset, problem });
  };

  const lexical: { readonly problem: ManualProblem; readonly offset: number }[] = [];
  const collect = (problem: ManualProblem, offset: number) => {
    lexical.push({ offset, problem });
  };
  const text = blankComments(input, collect);
  const lexemes = readLexemes(text, iterateRepairTokens(text), collect);
  // An unclosed string takes the rest of the input, closers included.
  const isSwallowed = lexical.some((found) => found.problem === "unclosed-string");

  /** Past this offset the structure is unknown. */
  const brokenAt = isUnstructuredPair(lexemes)
    ? reportPair(lexemes, repairable)
    : walk(text, lexemes, isSwallowed, { manual, repairable });

  for (const { offset, problem } of lexical) {
    // Where the structure breaks, the broken value itself says more.
    if (offset === brokenAt) {
      const index = errors.findIndex((error) => error.offset === offset);
      if (index >= 0) errors.splice(index, 1);
    }
    manual(problem, offset, offset <= brokenAt);
  }

  return errors.sort((first, second) => first.offset - second.offset);
};

const reportPair = (
  lexemes: readonly Lexeme[],
  repairable: (problem: RepairableProblem, offset: number) => void,
): number => {
  repairable("adjacent-values", lexemes[1]?.startOffset ?? 0);
  return Number.POSITIVE_INFINITY;
};

interface Reporter {
  readonly manual: (problem: ManualProblem, offset: number) => void;
  readonly repairable: (problem: RepairableProblem, offset: number) => void;
}

/** Returns the offset where the structure breaks, or Infinity. */
const walk = (
  input: string,
  lexemes: readonly Lexeme[],
  isSwallowed: boolean,
  { manual, repairable }: Reporter,
): number => {
  const scan = createScan(input, lexemes);
  let state: State = scan.start;
  let hasManual = false;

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

    for (const fix of added) {
      const lexeme = lexemes[index];
      if (fix.ruleId === "trailing-comma") {
        repairable("trailing-comma", fix.startOffset);
      } else if (fix.ruleId === "single-quote-delimiters") {
        // One error for the two quotes of one string.
        if (fix.startOffset === lexeme?.startOffset) {
          repairable("single-quotes", fix.startOffset);
        }
      } else if (
        (fix.ruleId === "missing-comma" || fix.ruleId === "missing-colon") &&
        // Next to a broken value the place of a separator is a guess.
        !lexeme?.isMalformed &&
        !lexemes[index - 1]?.isMalformed
      ) {
        repairable(fix.ruleId, lexeme?.startOffset ?? fix.startOffset);
      }
    }
  };

  for (let index = 0; index < lexemes.length; index += 1) {
    const lexeme = lexemes[index];
    if (lexeme === undefined) break;
    const next = scan.step(state, index);
    if (next !== null) {
      reportFixes(next, index);
      state = next;
      continue;
    }

    const { expect } = state;
    const isValueExpected = expect === "value" || expect === "first-item";
    const isKeyExpected = expect === "key" || expect === "first-key";

    // A comma too many, or a value left out, does not hide what follows.
    if (lexeme.kind === "," && (isValueExpected || isKeyExpected)) {
      manual("extra-comma", lexeme.startOffset);
      hasManual = true;
      continue;
    }
    if (expect === "value" && (lexeme.kind === "}" || lexeme.kind === ",")) {
      manual("value-expected", lexeme.startOffset);
      hasManual = true;
      state = { ...state, expect: "after-value" };
      index -= 1;
      continue;
    }

    if (!hasManual && index === lexemes.length - 2 && isAdjacentLastValue(lexemes)) {
      repairable("adjacent-values", lexeme.startOffset);
      return Number.POSITIVE_INFINITY;
    }

    manual(breakProblem(state), lexeme.startOffset);
    return lexeme.startOffset;
  }

  if (isSwallowed) return Number.POSITIVE_INFINITY;

  if (state.expect !== "after-value") {
    manual(breakProblem(state), input.length);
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
