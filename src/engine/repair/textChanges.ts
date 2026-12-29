/**
 * What JSON needs changed inside one text: a double quote in other quotes, an
 * escaped single quote, or a raw control character. The search, the limit check
 * and the error list all read a text here, so they count the same changes.
 */
import type { TextChangeKind } from "../../domain/repair";
import { isNumberForm } from "./looseForms";
import { isLineBreak, isQuoteMark } from "./textBounds";
import { isPlainValue } from "./tokenizer";

export type TextState =
  /** Not one closed text of a kind that can be repaired. */
  | "broken"
  /** A quote inside it can also be the end of a text. */
  | "inner-quote"
  | "sound"
  /** Sound, once its raw control characters have their escapes. */
  | "with-controls";

export type ReportTextChange = (
  kind: TextChangeKind | "line-break-in-text",
  startOffset: number,
  endOffset: number,
  replacement: string,
) => void;

/**
 * How a text is read. The last two rest on an assumption, so a safe repair never
 * uses them. An "unclosed" text has no closing quote, and `end` is the offset after
 * its last character.
 */
export type TextForm = "closed" | "with-line-breaks" | "unclosed";

/** The quotes that a repair may replace, or keep, and the end of each. */
const CLOSING_QUOTES: Readonly<Record<string, string>> = {
  '"': '"',
  "'": "'",
  "`": "`",
  "‘": "’",
  "“": "”",
};
const BACKSLASH = 92;
const FIRST_PRINTABLE = 32;
const UNICODE_ESCAPE = /^[\da-f]{4}$/iu;
const STRUCTURE = "{}[]:,;=";
const SPACE = /\s/u;

/**
 * Reads the text from its opening quote up to `end`, the offset after its
 * closing one. Changes are reported while reading, so they count only when the
 * text is sound. The quotes around it are not reported.
 */
export const readText = (
  input: string,
  start: number,
  end: number,
  onChange?: ReportTextChange,
  form: TextForm = "closed",
): TextState => {
  const quote = input.charAt(start);
  const closing = CLOSING_QUOTES[quote];
  const last = form === "unclosed" ? end : end - 1;
  if (closing === undefined) return "broken";
  if (form !== "unclosed" && closing !== input.charAt(last)) return "broken";

  let hasControls = false;
  let hasQuotes = false;
  let offset = start + 1;

  while (offset < last) {
    const code = input.charCodeAt(offset);
    const char = input.charAt(offset);

    if (code === BACKSLASH) {
      const length = escapeLength(input, offset, quote);
      // In "“a\”" the closing mark is not part of an escape.
      if (length === 0 || offset + length > last) return "broken";
      if (input.charAt(offset + 1) === "'") {
        onChange?.("escaped-single-quote", offset, offset + length, "'");
      }
      offset += length;
      continue;
    }

    if (code < FIRST_PRINTABLE) {
      const isBreak = isLineBreak(char);
      if (isBreak && form !== "with-line-breaks") return "broken";
      hasControls = true;
      onChange?.(
        isBreak ? "line-break-in-text" : "control-character",
        offset,
        offset + 1,
        escapeOfControl(char),
      );
    } else if (char === '"') {
      hasQuotes = true;
      onChange?.("unescaped-double-quote", offset, offset + 1, '\\"');
    } else if (char === "'" || isQuoteMark(char)) {
      // In ‘it’s’ the first closing mark may be the end.
      const isOwn = char === quote || char === closing;
      if (isOwn) return "inner-quote";
      hasQuotes = true;
    } else if (quote === "`" && char === "$" && input.charAt(offset + 1) === "{") {
      return "broken";
    }
    offset += 1;
  }

  // A text in double quotes is JSON already, whatever quotes it holds.
  if (hasQuotes && quote !== '"' && mayBeSeveralTexts(input, start, last + 1)) {
    return "inner-quote";
  }
  return hasControls ? "with-controls" : "sound";
};

/**
 * Whether the quotes inside a text can be the ends of several texts. Then one
 * stands beside a separator, as in 'a","b', or two have nothing or only values
 * and separators between them, as in 'a" 1, 2 "b'. An escaped quote is not an end.
 */
export const mayBeSeveralTexts = (
  input: string,
  start: number,
  end: number,
): boolean => {
  const quote = input.charAt(start);
  const last = end - 1;
  let afterQuote: number | null = null;

  for (let offset = start + 1; offset < last; offset += 1) {
    const char = input.charAt(offset);
    if (char === "\\") {
      offset += 1;
    } else if (char !== quote && (char === '"' || char === "'" || isQuoteMark(char))) {
      if (
        isBesideStructure(input, offset, start, last) ||
        (afterQuote !== null && holdsOnlyValues(input, afterQuote, offset))
      ) {
        return true;
      }
      afterQuote = offset + 1;
    }
  }
  return false;
};

/** Numbers, true, false and null with spaces or structure between, or nothing. */
const holdsOnlyValues = (input: string, start: number, end: number): boolean => {
  const isBetweenWords = (at: number): boolean => {
    const code = input.charCodeAt(at);
    // No printable ASCII character is a space, and most characters are one.
    const isPrintable = code > FIRST_PRINTABLE && code < 127;
    const char = input.charAt(at);
    return isPrintable ? STRUCTURE.includes(char) : SPACE.test(char);
  };

  let offset = start;
  while (offset < end) {
    if (isBetweenWords(offset)) {
      offset += input.startsWith("=>", offset) ? 2 : 1;
      continue;
    }
    let wordEnd = offset + 1;
    while (wordEnd < end && !isBetweenWords(wordEnd)) wordEnd += 1;
    const word = input.slice(offset, wordEnd);
    if (!isPlainValue(word) && !isNumberForm(word)) return false;
    offset = wordEnd;
  }
  return true;
};

/** The length of the escape at a backslash, or 0 for one that is not known. */
const escapeLength = (input: string, offset: number, quote: string): number => {
  const char = input.charAt(offset + 1);
  if (char === "u") {
    return UNICODE_ESCAPE.test(input.slice(offset + 2, offset + 6)) ? 6 : 0;
  }
  if (char === "'") return quote === "'" ? 2 : 0;
  return char !== "" && '"\\/bfnrt'.includes(char) ? 2 : 0;
};

const escapeOfControl = (char: string): string => JSON.stringify(char).slice(1, -1);

/** As in 'a","b', which may be two texts. Spaces do not count. */
const isBesideStructure = (
  input: string,
  offset: number,
  start: number,
  last: number,
): boolean => {
  let before = offset - 1;
  while (before > start && SPACE.test(input.charAt(before))) before -= 1;
  let after = offset + 1;
  while (after < last && SPACE.test(input.charAt(after))) after += 1;
  return (
    (before > start && STRUCTURE.includes(input.charAt(before))) ||
    (after < last && STRUCTURE.includes(input.charAt(after)))
  );
};
