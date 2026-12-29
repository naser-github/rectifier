/**
 * Reads what is JSON already, straight into the list of lexemes. A large input has
 * millions of values and characters, and nearly all of them need no repair. Going
 * through a token for each took most of the time of a validation.
 *
 * It decides nothing: it stops in front of all that is not surely plain, and
 * `readLexemes` takes that from the tokens. So stopping too early is only slow.
 */
import type { LexemeStore } from "./lexemes";
import { isPlainValue } from "./tokenizer";

const QUOTE = 34;
const COMMA = 44;
const MINUS = 45;
const DIGIT_0 = 48;
const DIGIT_9 = 57;
const COLON = 58;
const LIST_CLOSER = 93;
const BACKSLASH = 92;
const LETTER_U = 117;
const OBJECT_CLOSER = 125;
const FIRST_PRINTABLE = 32;

/** `+`, `-`, `.`, `E` and `e`. */
const NUMBER_SIGNS = [43, MINUS, 46, 69, 101];
const PLAIN_ESCAPES = '"\\/bfnrt';
const UNICODE_ESCAPE = /^[\da-f]{4}$/iu;
/** Only a word that starts with one of these can be plain. */
const WORDS = ["true", "false", "null"] as const;

const isSpace = (code: number): boolean =>
  code === 32 || code === 10 || code === 13 || code === 9;

/** What may stand behind a plain number or word. NaN is the end of the input. */
const endsWord = (code: number): boolean =>
  code === COMMA ||
  code === LIST_CLOSER ||
  code === OBJECT_CLOSER ||
  code === COLON ||
  isSpace(code) ||
  Number.isNaN(code);

/** The offset after the closing quote, or -1 when a repair may have to change it. */
const endOfPlainText = (input: string, start: number): number => {
  let offset = start + 1;
  for (;;) {
    const code = input.charCodeAt(offset);
    if (code === QUOTE) return offset + 1;
    // A control character, or NaN behind the end of the input.
    if (!(code >= FIRST_PRINTABLE)) return -1;
    if (code !== BACKSLASH) offset += 1;
    else if (input.charCodeAt(offset + 1) === LETTER_U) {
      if (!UNICODE_ESCAPE.test(input.slice(offset + 2, offset + 6))) return -1;
      offset += 6;
    } else {
      const escape = input.charAt(offset + 1);
      if (escape === "" || !PLAIN_ESCAPES.includes(escape)) return -1;
      offset += 2;
    }
  }
};

const isDigit = (code: number): boolean => code >= DIGIT_0 && code <= DIGIT_9;

/** The offset after a number or a word of JSON, or -1 for anything else. */
const endOfPlainWord = (input: string, start: number): number => {
  const first = input.charCodeAt(start);
  if (first !== MINUS && !isDigit(first)) {
    const word = WORDS.find((one) => input.startsWith(one, start));
    if (word === undefined) return -1;
    const end = start + word.length;
    return endsWord(input.charCodeAt(end)) ? end : -1;
  }

  let end = start + 1;
  let code = input.charCodeAt(end);
  while (isDigit(code)) code = input.charCodeAt((end += 1));
  if (endsWord(code) && isDigit(first) && (first !== DIGIT_0 || end === start + 1)) {
    return end;
  }
  while (isDigit(code) || NUMBER_SIGNS.includes(code)) {
    code = input.charCodeAt((end += 1));
  }
  return endsWord(code) && isPlainValue(input.slice(start, end)) ? end : -1;
};

/**
 * Adds the plain lexemes from `start` on, and gives the offset behind the last one.
 * Nothing that ends behind `limit` is read, and no text that starts at `stopAt`.
 */
export const addPlainLexemes = (
  input: string,
  lexemes: LexemeStore,
  start: number,
  limit: number,
  stopAt: number | undefined,
): number => {
  let offset = start;
  /** Behind a value the next one may touch it, or stand beside other quotes. */
  let isBehindValue = lexemes.kindAt(lexemes.length - 1) === "value";

  while (offset < limit) {
    const code = input.charCodeAt(offset);
    if (isSpace(code)) {
      offset += 1;
      continue;
    }
    if (lexemes.addStructure(code, offset)) {
      isBehindValue = false;
      offset += 1;
      continue;
    }
    if (isBehindValue || offset === stopAt) break;

    const isText = code === QUOTE;
    const end = isText ? endOfPlainText(input, offset) : endOfPlainWord(input, offset);
    if (end < 0 || end > limit) break;
    lexemes.addPlainValue(offset, end, isText);
    isBehindValue = true;
    offset = end;
  }
  return offset;
};
