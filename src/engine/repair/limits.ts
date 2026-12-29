/**
 * Caps on what Repair JSON works on. Tokens, fixes and open containers each take
 * memory, so a 10 MB input made of errors would need gigabytes. This pass
 * builds no list and runs before any of them is built. Valid JSON is never
 * checked against these limits.
 */
import { MAX_DIAGNOSTICS } from "../../domain/diagnostics";
import {
  BYTE_ORDER_MARK,
  findCodeFence,
  isBareName,
  isNumberForm,
  NON_BREAKING_SPACE,
  PYTHON_WORDS,
} from "./looseForms";
import {
  createMarkReader,
  endOfComment,
  endOfString,
  isCommentStart,
  isQuoteMark,
} from "./textBounds";
import { readText } from "./textChanges";

export const MAX_REPAIR_DEPTH = 100_000;
/**
 * A change is one fix, one comment, one string in other quotes, one character or line
 * break in a string that needs an escape, one closing quote, one name, number or word
 * in another form, one opener or closer around all values, or one mark or non-breaking
 * space around the values. However the input is read, it needs as many fixes: one for
 * each place between two values, and the same number of closers.
 */
export const MAX_REPAIR_CHANGES = 1_000_000;

export interface RepairLimitBreach {
  readonly limit: "changes" | "depth";
  /** The text before this offset is small enough to list errors for. */
  readonly errorPrefixEnd: number;
}

/** What was read last, which decides whether the next item needs a change. */
type Last = "comma" | "other" | "value";

// Space, tab, line feed and carriage return.
const isWhitespace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 13;

// ASCII letters, digits and _ $ + - . make a word. Other ASCII is junk.
const WORD_CHARS = /[\w$+\-.]|\P{ASCII}/u;
/** The same for each ASCII code, because this is asked for every character. */
const IS_ASCII_WORD = Array.from({ length: 128 }, (_, code) =>
  WORD_CHARS.test(String.fromCharCode(code)),
);

/** Whether a character that is not space goes on with a word. */
const isInWord = (input: string, offset: number): boolean => {
  const code = input.charCodeAt(offset);
  if (code < 128) return IS_ASCII_WORD[code] === true;
  const char = input.charAt(offset);
  return char !== NON_BREAKING_SPACE && !isQuoteMark(char) && WORD_CHARS.test(char);
};

const isNameBetween = (input: string, start: number, end: number): boolean =>
  start >= 0 && isBareName(input.slice(start, end));

/**
 * `changesBefore` is what a likely reading has changed already to get this input. The
 * closing quotes that a text lacks are only known there. In the original each of them
 * makes a text run on, which counts as a line break or a missing comma.
 */
export const findRepairLimitBreach = (
  input: string,
  changesBefore = 0,
): RepairLimitBreach | null => {
  /** The open containers: 1 for an object, 0 for a list. */
  const open: (0 | 1)[] = [];
  let openObjects = 0;
  let changes = changesBefore;
  /** About the values outside every container, which may lack a list or braces. */
  let hasOuterValue = false;
  let hasOuterPair = true;
  let errorPrefixEnd = -1;
  let last: Last = "other";
  let offset = 0;
  /** Where the last word starts and ends, when nothing came behind it yet. */
  let wordStart = -1;
  let wordEnd = -1;
  const endOfMarked = createMarkReader(input);
  const fence = findCodeFence(input);

  const change = (): void => {
    changes += 1;
    if (changes === MAX_DIAGNOSTICS + 1) errorPrefixEnd = offset;
  };
  const missOuterPair = (): void => {
    if (!hasOuterPair) return;
    hasOuterPair = false;
    change();
    change();
  };
  const startOuterValue = (): void => {
    if (open.length > 0) return;
    if (hasOuterValue) missOuterPair();
    hasOuterValue = true;
  };
  /** Also closes the inner containers that lack their own closer. */
  const close = (kind: 0 | 1): void => {
    const isOpen = kind === 1 ? openObjects > 0 : openObjects < open.length;
    for (let last = open.pop(); last !== undefined; last = open.pop()) {
      openObjects -= last;
      if (last === kind || !isOpen) return;
      change();
    }
  };
  const value = (): void => {
    startOuterValue();
    if (last === "value") change();
    last = "value";
  };
  const text = (end: number): void => {
    let found = 0;
    const state = readText(
      input,
      offset,
      end,
      () => {
        found += 1;
      },
      "with-line-breaks",
    );
    // A broken text is not repaired, so nothing in it is a change.
    if (state !== "sound" && state !== "with-controls") return;
    for (; found > 0; found -= 1) change();
  };

  /** Gives the end of the word. */
  const takeWord = (firstChar: string): number => {
    value();
    let end = offset + 1;
    while (end < input.length && isInWord(input, end)) end += 1;
    wordStart = offset;
    wordEnd = end;
    // Most words start in another way, so few are cut out of the input.
    if ("+-.FNT".includes(firstChar)) {
      const word = input.slice(offset, end);
      if (isNumberForm(word) || PYTHON_WORDS.has(word)) change();
    }
    return end;
  };

  while (offset < input.length) {
    const char = input.charAt(offset);
    let next = offset + 1;

    const isFence = offset === fence.openStart || offset === fence.closeStart;
    if (!isFence && isWhitespace(input.charCodeAt(offset))) {
      offset = next;
      continue;
    }

    const isSpace = char === NON_BREAKING_SPACE;
    const lastWordStart = wordStart;
    if (!isSpace) wordStart = -1;

    if (isFence) {
      change();
      next = offset === fence.openStart ? fence.openEnd : fence.closeEnd;
    } else if (IS_ASCII_WORD[input.charCodeAt(offset)] === true) {
      // Also a branch below. Most characters are one, so it comes first.
      next = takeWord(char);
    } else if (char === ",") {
      if (last !== "value") change();
      last = "comma";
    } else if (isSpace || (offset === 0 && char === BYTE_ORDER_MARK)) {
      change();
    } else if (char === '"' || char === "'") {
      value();
      if (char === "'") change();
      const end = endOfString(input, offset);
      if (end !== null) text(end);
      next = end ?? input.length;
    } else if (isCommentStart(input, offset)) {
      change();
      next = endOfComment(input, offset);
    } else if (isQuoteMark(char)) {
      value();
      change();
      next = endOfMarked(offset);
      if (next > offset + 1) text(next);
    } else if (char === ";" || char === "=") {
      // Read as the comma or colon that it stands for.
      change();
      if (char === "=" && open.length === 0) missOuterPair();
      if (char === "=" && isNameBetween(input, lastWordStart, wordEnd)) change();
      last = char === ";" ? "comma" : "other";
      if (input.startsWith("=>", offset)) next += 1;
    } else if (char === "{" || char === "[") {
      startOuterValue();
      if (last === "value") change();
      open.push(char === "{" ? 1 : 0);
      openObjects += char === "{" ? 1 : 0;
      last = "other";
    } else if (char === "}" || char === "]") {
      if (last === "comma") change();
      close(char === "}" ? 1 : 0);
      last = "value";
    } else if (char === ":") {
      if (open.length === 0) missOuterPair();
      if (isNameBetween(input, lastWordStart, wordEnd)) change();
      last = "other";
    } else if (isInWord(input, offset)) {
      next = takeWord(char);
    } else {
      change();
      last = "value";
    }

    const isTooDeep = open.length > MAX_REPAIR_DEPTH;
    if (isTooDeep || changes > MAX_REPAIR_CHANGES) {
      return {
        errorPrefixEnd: errorPrefixEnd < 0 ? offset : errorPrefixEnd,
        limit: isTooDeep ? "depth" : "changes",
      };
    }
    offset = next;
  }

  return null;
};
