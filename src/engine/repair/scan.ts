/**
 * Reads the tokens of an input as a list of values and structure characters. The
 * grammar in `grammar.ts` then finds the fixes for it. What a text, a name or a number
 * needs does not depend on the structure, so `localRepairs` in `rules.ts` finds that.
 */
import type { Lexeme, LexemeKind, LexemeList, LexemeProblem } from "./lexemes";
import { createLexemeStore } from "./lexemes";
import type { OuterPart } from "./looseForms";
import {
  BYTE_ORDER_MARK,
  CODE_FENCE,
  findCodeFence,
  isBareName,
  isNumberForm,
  NON_BREAKING_SPACE,
  PYTHON_WORDS,
} from "./looseForms";
import { addPlainLexemes } from "./plainLexemes";
import { isLineBreak, isQuoteMark } from "./textBounds";
import { mayBeSeveralTexts, readText } from "./textChanges";
import type { RepairToken, RepairTokens } from "./tokenizer";

/** For places where the grammar already guarantees the value. */
export const present = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) {
    throw new Error("Repair scan lost its place.");
  }
  return value;
};

/** Where the texts start that may hold a whole property, in the order of the input. */
export type UnclearTexts = ArrayLike<number>;
const NO_UNCLEAR_TEXTS: UnclearTexts = [];

/**
 * Groups quotes and content into one value. Returns null when a token is
 * malformed: no fix may work around it. With `keepsProblems` a malformed token
 * becomes a value that names its problem, so that later errors can be located.
 */
export function readLexemes(
  input: string,
  tokens: RepairTokens,
  keepsProblems?: false,
  unclearTexts?: UnclearTexts,
): LexemeList | null;
export function readLexemes(
  input: string,
  tokens: RepairTokens,
  keepsProblems: true,
): LexemeList;
export function readLexemes(
  input: string,
  tokens: RepairTokens,
  keepsProblems = false,
  unclearTexts: UnclearTexts = NO_UNCLEAR_TEXTS,
): LexemeList | null {
  const lexemes = createLexemeStore(input.length);
  const lastLexeme = () => lexemes.get(lexemes.length - 1);

  /** Scalars that touch a broken one, such as "@bad", are one broken value. */
  const addScalar = (start: number, end: number, problem: LexemeProblem | null) => {
    const last = lastLexeme();
    if (
      keepsProblems &&
      last?.kind === "value" &&
      !last.isString &&
      last.endOffset === start &&
      (problem !== null || last.problem !== undefined)
    ) {
      lexemes.replaceLast({
        ...last,
        endOffset: end,
        problem: joinedProblem(last.problem, problem),
      });
      return;
    }

    lexemes.add({
      ...valueLexeme(start, end, false, false),
      isEndUnknown: problem === "other-quote",
      problem: problem ?? undefined,
    });
  };

  const { outerParts } = lexemes;
  let unclearIndex = 0;
  const isUnclearText = (startOffset: number): boolean => {
    if (unclearTexts[unclearIndex] !== startOffset) return false;
    unclearIndex += 1;
    return true;
  };
  /** How many of the outer parts have been compared with what follows them. */
  let checkedParts = 0;
  /** The last lexeme is a word, and only a colon behind it can make it a name. */
  let isWordOpen = false;

  /** Whether everything in front of this lexeme can stay in a repair. */
  const closeGap = (kind: LexemeKind | undefined): boolean => {
    let isSound = true;
    if (isWordOpen) {
      isWordOpen = false;
      const word = present(lastLexeme());
      const isName =
        (kind === ":" || kind === "=") &&
        isBareName(input.slice(word.startOffset, word.endOffset));
      if (isName) lexemes.replaceLast({ ...word, problem: "unquoted-name" });
      else isSound = false;
    }
    if (checkedParts < outerParts.length) {
      if (!isClearSpace(lexemes.kindAt(lexemes.length - 1), kind)) {
        for (let index = checkedParts; index < outerParts.length; index += 1) {
          const part = present(outerParts[index]);
          if (part.kind !== "non-breaking-space") continue;
          outerParts[index] = { ...part, isClear: false };
          isSound = false;
        }
      }
      checkedParts = outerParts.length;
    }
    return isSound;
  };

  // The last line of a code fence starts with its line break, which is no space there.
  const { closeStart } = findCodeFence(input);
  const plainLimit = closeStart < 0 ? input.length : closeStart;
  const rest = tokens[Symbol.iterator]() as Iterator<RepairToken, undefined>;

  /** Goes on to the next token that is not plain. */
  const readNext = (): IteratorResult<RepairToken, undefined> => {
    // What came last must be compared with the next token first.
    if (!isWordOpen && checkedParts === outerParts.length) {
      const stopAt = unclearTexts[unclearIndex];
      tokens.skipTo(
        addPlainLexemes(input, lexemes, tokens.offset(), plainLimit, stopAt),
      );
    }
    return rest.next();
  };

  for (let read = readNext(); read.done !== true; read = readNext()) {
    const token = read.value;

    if (token.kind === "unknown") {
      const kind = outerKind(token);
      const last = kind === "non-breaking-space" ? lastLexeme() : undefined;
      // In "undefined\u00a0" the space belongs to the broken word.
      const isPartOfWord =
        keepsProblems &&
        last?.endOffset === token.startOffset &&
        !last.isString &&
        last.problem !== undefined &&
        last.problem !== "number-form" &&
        last.problem !== "python-word" &&
        !isWordOpen;
      if (kind !== null && !isPartOfWord) {
        const { endOffset, startOffset } = token;
        outerParts.push({ endOffset, isClear: true, kind, startOffset });
        continue;
      }
    }
    if ((isWordOpen || checkedParts < outerParts.length) && !closeGap(kindOf(token))) {
      if (!keepsProblems) return null;
    }

    if (token.kind !== "syntax") {
      const isBroken = token.kind === "invalid" || token.kind === "unknown";
      const problem = isBroken ? wordProblem(token.kind, token.source) : null;
      isWordOpen = problem === "bad-word";
      if (isBroken && !isWordOpen && problem !== "number-form" && !keepsProblems) {
        return null;
      }
      addScalar(token.startOffset, token.endOffset, problem);
      continue;
    }

    const isMarked = isQuoteMark(token.source);
    if (token.source !== '"' && token.source !== "'" && !isMarked) {
      lexemes.add({
        endOffset: token.endOffset,
        isEndUnknown: false,
        isSingleQuoted: false,
        isString: false,
        kind: (token.source === "=>" ? "=" : token.source) as LexemeKind,
        problem: undefined,
        startOffset: token.startOffset,
      });
      continue;
    }

    const content = present(rest.next().value);
    const isClosed = content.kind === "string";
    const state = isClosed
      ? readText(input, token.startOffset, content.endOffset + 1)
      : "broken";
    const isSound = state === "sound" || state === "with-controls";
    if (!isSound && !keepsProblems) {
      return null;
    }
    const lexeme = valueLexeme(
      token.startOffset,
      // An unclosed string has no closing quote to step over.
      content.endOffset + (isClosed ? 1 : 0),
      true,
      token.source === "'",
    );
    if (isSound) {
      const unclear = unclearNeighbour(input, lexemes, lexeme);
      if (unclear !== null && !keepsProblems) return null;
      if (unclear !== null && unclear !== lexeme) {
        lexemes.replaceLast({ ...unclear, problem: "inner-quote" });
      }
      const controls = state === "with-controls" ? "control-character" : undefined;
      // An assumed text has no control characters left.
      const own = isUnclearText(lexeme.startOffset) ? "unclear-text" : controls;
      lexemes.add({ ...lexeme, problem: unclear === lexeme ? "inner-quote" : own });
    } else if (isMarked) {
      lexemes.add({
        ...lexeme,
        // “a": "b” may be two texts with mixed quotes.
        isEndUnknown: content.source.includes('"'),
        problem: "other-quote",
      });
    } else if (
      // A quote that touches the value before it may be a closing one itself.
      !isTouchingValue(lastLexeme(), lexeme.startOffset) &&
      isRunOver(input, content.source, isClosed ? lexeme.endOffset : null)
    ) {
      lexemes.add({ ...lexeme, isEndUnknown: true, problem: "missing-line-quote" });
    } else {
      const closedProblem = state === "inner-quote" ? "inner-quote" : "bad-string";
      lexemes.add({ ...lexeme, problem: isClosed ? closedProblem : "unclosed-string" });
    }
    // The closing quote says nothing more.
    if (isClosed) rest.next();
  }

  return closeGap(undefined) || keepsProblems ? lexemes : null;
}

const kindOf = ({ kind, source }: RepairToken): LexemeKind => {
  if (kind !== "syntax" || source === '"' || source === "'" || isQuoteMark(source)) {
    return "value";
  }
  return (source === "=>" ? "=" : source) as LexemeKind;
};

/** What a repair can take out of the input, or null for any other character. */
const outerKind = ({ source, startOffset }: RepairToken): OuterPart["kind"] | null => {
  if (source === NON_BREAKING_SPACE) return "non-breaking-space";
  if (source === BYTE_ORDER_MARK && startOffset === 0) return "byte-order-mark";
  // The lines of a complete fence hold their line break. A lone mark does not.
  return source.length > CODE_FENCE.length ? "code-fence" : null;
};

const isSeparator = (kind: LexemeKind | undefined): boolean =>
  kind === "," || kind === ";";

/**
 * Whether a non-breaking space between these two is only a space. `1\u00a0234` may
 * be one number, and beside a comma or in an empty container a value may be lost.
 */
const isClearSpace = (
  before: LexemeKind | undefined,
  after: LexemeKind | undefined,
): boolean => {
  if (isSeparator(before) || isSeparator(after)) return false;
  const isOpener = before === "{" || before === "[";
  if (after === "}" || after === "]") return !isOpener;
  const isValue = after === "value" || after === "{" || after === "[";
  return (
    !isValue || isOpener || before === undefined || before === ":" || before === "="
  );
};

/**
 * A text in double quotes is one text, except where a text in other quotes stands
 * beside it with no separator, as in `'a' "b“,'c"`. There the quotes are mixed,
 * so its own inner quotes may be ends too. Gives the text that is in doubt.
 */
const unclearNeighbour = (
  input: string,
  lexemes: LexemeList,
  next: Lexeme,
): Lexeme | null => {
  if (lexemes.kindAt(lexemes.length - 1) !== "value") return null;
  const previous = lexemes.get(lexemes.length - 1);
  if (previous?.isString !== true) return null;

  const isDouble = ({ startOffset }: Lexeme) => input[startOffset] === '"';
  if (isDouble(previous) === isDouble(next)) return null;
  const text = isDouble(next) ? next : previous;
  // A broken text already has its own problem.
  if (
    text.problem !== undefined &&
    text.problem !== "control-character" &&
    text.problem !== "unclear-text"
  ) {
    return null;
  }
  return mayBeSeveralTexts(input, text.startOffset, text.endOffset) ? text : null;
};

/** "None@" is no longer the word None, and the quote in "5”" opens no text. */
const joinedProblem = (
  first: LexemeProblem | undefined,
  second: LexemeProblem | null,
): LexemeProblem => {
  if (first === "python-word" || first === "no-such-word") return "bad-word";
  // With more characters it is no longer a number that a repair takes.
  if ((first ?? second) === "number-form") return "bad-number";
  return first ?? (second === null || second === "other-quote" ? "bad-word" : second);
};

/** JSON as it is: structure, a number or word, or a text in double quotes. */
export const isPlainLexeme = (
  input: string,
  lexemes: LexemeList,
  index: number,
): boolean =>
  lexemes.problemAt(index) === undefined &&
  (!lexemes.isStringAt(index) || input[lexemes.startAt(index)] === '"');

export const isTouchingValue = (
  previous: Lexeme | undefined,
  offset: number,
): boolean => previous?.kind === "value" && previous.endOffset === offset;

// The start of a word. A separator, a bracket or another quote is not one.
const WORD_START = /[^\s{}[\]:,;=+/#"']/u;
const ONLY_STRUCTURE = /^[\s{}[\]:,]*$/u;

/**
 * Whether a string most likely lost its closing quote on its own line. Its end
 * is then the opening quote of a later text: only brackets, commas and spaces
 * stand before it on its line, and a word starts right after it. A real line
 * break inside a closed text does not look like this.
 */
const isRunOver = (input: string, content: string, end: number | null): boolean => {
  let lastBreak = content.length - 1;
  while (lastBreak >= 0 && !isLineBreak(content[lastBreak])) lastBreak -= 1;
  if (lastBreak < 0) return false;

  return (
    end === null ||
    (WORD_START.test(input.charAt(end)) &&
      ONLY_STRUCTURE.test(content.slice(lastBreak + 1)))
  );
};

const MISSING_WORDS = new Set(["undefined", "NaN", "Infinity", "-Infinity"]);

const wordProblem = (kind: "invalid" | "unknown", source: string): LexemeProblem => {
  if (kind === "unknown") {
    return source !== CODE_FENCE && isQuoteMark(source[0])
      ? "other-quote"
      : "bad-character";
  }
  if (PYTHON_WORDS.has(source)) return "python-word";
  if (MISSING_WORDS.has(source)) return "no-such-word";
  if (isNumberForm(source)) return "number-form";
  return /^[-+.\d]/u.test(source) ? "bad-number" : "bad-word";
};

const valueLexeme = (
  startOffset: number,
  endOffset: number,
  isString: boolean,
  isSingleQuoted: boolean,
): Lexeme => ({
  endOffset,
  isEndUnknown: false,
  isSingleQuoted,
  isString,
  kind: "value",
  problem: undefined,
  startOffset,
});
