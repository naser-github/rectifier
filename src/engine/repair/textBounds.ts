/**
 * Where a text or a comment ends. The token pass and the limit check both use
 * this, so that a quote or a comment sign means the same to both. If they
 * disagreed, the limit check could miss millions of errors.
 */

import { CODE_FENCE } from "./looseForms";

const BACKSLASH = 92;

/** The offset after the closing quote, or null when the text never ends. */
export const endOfString = (input: string, start: number): number | null => {
  const quote = input.charCodeAt(start);
  let offset = start + 1;
  while (offset < input.length) {
    const code = input.charCodeAt(offset);
    if (code === quote) return offset + 1;
    offset += code === BACKSLASH ? 2 : 1;
  }
  return null;
};

export const isLineBreak = (char: string | undefined): boolean =>
  char === "\n" || char === "\r";

/** Only outside a text, where the callers use it. */
export const isCommentStart = (input: string, offset: number): boolean => {
  const char = input[offset];
  if (char === "#") return true;
  return char === "/" && (input[offset + 1] === "/" || input[offset + 1] === "*");
};

/** The offset after a comment. One without its end takes the rest of the input. */
export const endOfComment = (input: string, start: number): number => {
  if (input[start + 1] === "*" && input[start] === "/") {
    const close = input.indexOf("*/", start + 2);
    return close < 0 ? input.length : close + 2;
  }
  let offset = start;
  while (offset < input.length && !isLineBreak(input[offset])) offset += 1;
  return offset;
};

/** The opening marks that people get instead of a straight quote, and their ends. */
const CLOSING_MARKS: Readonly<Record<string, string>> = {
  "`": "`",
  "‘": "’",
  "’": "’",
  "‚": "‘’",
  "‛": "’",
  "“": "”",
  "”": "”",
  "„": "“”",
  "‟": "”",
};
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
// What may follow the end of a text. The mark in "it’s" is not one.
const AFTER_TEXT = /[\s{}[\]:,;=/#]/u;

/** Asked for each character of an input, so it is no lookup by name. */
export const isQuoteMark = (char: string | undefined): boolean => {
  if (char === "`") return true;
  // All others stand together, from ‘ to ‟.
  return char !== undefined && char >= "‘" && char <= "‟" && char.length === 1;
};

/**
 * Reads curly quotes and backticks. The result gives the offset after the text
 * that starts at a mark. The mark stands alone, so only it is taken, when its
 * line has no closing mark or when it is an apostrophe inside a word.
 */
export const createMarkReader = (input: string): ((start: number) => number) => {
  // Per closing mark, the offset up to which none is left. Without it, a long
  // line of opening marks would be searched again for each of them.
  const searchedTo = new Map<string, number>();

  return (start) => {
    if (input.startsWith(CODE_FENCE, start)) return start + CODE_FENCE.length;

    const alone = start + 1;
    const closing = CLOSING_MARKS[input.charAt(start)] ?? "";
    if (alone <= (searchedTo.get(closing) ?? 0)) return alone;
    if (LETTER_OR_DIGIT.test(input.charAt(start - 1))) return alone;

    let offset = alone;
    for (; offset < input.length && !isLineBreak(input[offset]); offset += 1) {
      const next = offset + 1;
      if (
        closing.includes(input.charAt(offset)) &&
        (next === input.length || AFTER_TEXT.test(input.charAt(next)))
      ) {
        return next;
      }
    }
    searchedTo.set(closing, offset);
    return alone;
  };
};
