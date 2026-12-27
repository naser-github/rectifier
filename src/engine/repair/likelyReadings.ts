/**
 * Finds the ways to read an input that rest on an assumption, such as "this text
 * ends at the end of its line". A reading holds only what it assumes. The search for
 * safe repairs then runs on the assumed text, so a missing comma beside an assumed
 * text needs no rule of its own.
 *
 * To add a likely rule: give its assumption a check in `assumptionChecks.ts`, and
 * its readings here. Rules that apply together belong in one reading. Readings
 * that exclude each other become choices.
 */
import type { RepairAssumption, SyntaxEdit } from "../../domain/repair";
import { PYTHON_WORDS } from "./looseForms";
import { isQuoteMark } from "./textBounds";
import { iterateRepairTokens } from "./tokenizer";

export interface LikelyReading {
  /** At least one, in the order of the text. */
  readonly assumptions: readonly RepairAssumption[];
  /**
   * What the assumptions write, in the order of the text. Each edit carries the
   * kind of its assumption, or the kind of a change inside an assumed text.
   */
  readonly edits: readonly SyntaxEdit[];
  /** What it means, for one of several choices: `Read " 2" as text`. */
  readonly label: string;
}

/** Steps 10 and 11 of `docs/features/repair-rules/PLAN.md` add more readings. */
export const findLikelyReadings = (input: string): readonly LikelyReading[] => {
  const reading = readWordsAndComments(input);
  return reading === null ? [] : [reading];
};

/** Without any of these the tokens need not be read. Most inputs have none. */
const WORD_OR_COMMENT = /#|\/[/*]|True|False|None/u;

// One list for each: a document can have a million comments.
const COMMENT = ["comment"] as const;
const PYTHON_WORD = ["python-word"] as const;

/**
 * Every comment is a space, and every `True`, `False` or `None` is the word of JSON.
 * Whether a word stands in the place of a value is for the search that follows.
 */
const readWordsAndComments = (input: string): LikelyReading | null => {
  if (!WORD_OR_COMMENT.test(input)) return null;

  const assumptions: RepairAssumption[] = [];
  const edits: SyntaxEdit[] = [];
  const assume = (
    kinds: typeof COMMENT | typeof PYTHON_WORD,
    startOffset: number,
    endOffset: number,
    replacement: string,
  ): void => {
    assumptions.push({ endOffset, kind: kinds[0], startOffset });
    edits.push({ endOffset, kinds, replacement, startOffset, type: "replace" });
  };

  let comments = 0;
  let unclosed = 0;
  const tokens = iterateRepairTokens(input, (startOffset, endOffset, isClosed) => {
    comments += 1;
    if (!isClosed) unclosed += 1;
    // A space, so that `1/* x */2` never becomes one number.
    assume(COMMENT, startOffset, endOffset, " ");
  });
  for (const { endOffset, kind, source, startOffset } of tokens) {
    // Without the line break of a comment it would find its closing mark.
    if (kind === "unknown" && source.length === 1 && isQuoteMark(source)) return null;
    const word = kind === "invalid" ? PYTHON_WORDS.get(source) : undefined;
    if (word !== undefined) assume(PYTHON_WORD, startOffset, endOffset, word);
  }

  if (unclosed > 0 || assumptions.length === 0) return null;
  const labels = [
    ...(comments > 0 ? ["Remove the comments"] : []),
    ...(comments < assumptions.length
      ? ["Read True, False and None as true, false and null"]
      : []),
  ];
  return { assumptions, edits, label: labels.join(". ") };
};
