/**
 * What stands just inside the quotes of a text. In `{"age:" 30}` the colon is not
 * missing: it was likely typed in front of the closing quote. So no repair adds a
 * character of structure beside a text that has the same one at that edge.
 */
import { isQuoteMark } from "./textBounds";

const STRUCTURE = "{}[]:,";
const CLOSERS = "}]";
const OTHER_SPACE = /\s/u;
const BACKSLASH = "\\";
const HEX_ESCAPE = /^\\u[\da-f]{4}$/iu;
const SPACE_ESCAPES = "nrtf";

/** The character of structure that this one is, also in a full-width form, or "". */
const structureOf = (char: string): string => {
  // Most characters are ASCII, and those are never another form of one.
  const plain = char < "\u0080" ? char : char.normalize("NFKC");
  return plain.length === 1 && STRUCTURE.includes(plain) ? plain : "";
};

const decodeHex = (escape: string): string =>
  String.fromCharCode(Number.parseInt(escape.slice(2), 16));

/** Asked for each edge of a million texts, and most characters are ASCII. */
const isSpace = (char: string): boolean =>
  char <= " "
    ? char === " " || (char >= "\t" && char <= "\r")
    : char >= "\u0080" && OTHER_SPACE.test(char);

const isTextEnd = (input: string, end: number): boolean => {
  const char = input.charAt(end - 1);
  return char === '"' || char === "'" || isQuoteMark(char);
};

/** The backslash at this offset starts an escape, and is not the end of `\\`. */
const isEscapeStart = (input: string, offset: number): boolean => {
  let start = offset;
  while (start > 0 && input.charAt(start - 1) === BACKSLASH) start -= 1;
  return (offset - start) % 2 === 0;
};

/**
 * The last character of structure in the text that ends at this offset. Spaces do not
 * count, and an escape is what it stands for. "" when something else stands there, or
 * no text ends here.
 */
export const lastInText = (input: string, end: number): string => {
  if (!isTextEnd(input, end)) return "";
  // At the latest it ends at the opening quote, which is no space.
  for (let at = end - 1; at > 0; ) {
    let char = input.charAt(at - 1);
    let length = 1;
    if (
      input.charAt(at - 6) === BACKSLASH &&
      HEX_ESCAPE.test(input.slice(at - 6, at)) &&
      isEscapeStart(input, at - 6)
    ) {
      char = decodeHex(input.slice(at - 6, at));
      length = 6;
    } else if (
      input.charAt(at - 2) === BACKSLASH &&
      SPACE_ESCAPES.includes(char) &&
      isEscapeStart(input, at - 2)
    ) {
      char = " ";
      length = 2;
    }
    if (!isSpace(char)) return structureOf(char);
    at -= length;
  }
  return "";
};

/** The same for the first character of the text that starts at this offset. */
export const firstInText = (input: string, start: number): string => {
  if (!isTextEnd(input, start + 1)) return "";
  for (let at = start + 1; at < input.length; ) {
    let char = input.charAt(at);
    let length = 1;
    if (char === BACKSLASH) {
      const long = input.slice(at, at + 6);
      if (HEX_ESCAPE.test(long)) {
        char = decodeHex(long);
        length = 6;
      } else if (SPACE_ESCAPES.includes(input.charAt(at + 1))) {
        char = " ";
        length = 2;
      }
    }
    if (!isSpace(char)) return structureOf(char);
    at += length;
  }
  return "";
};

/**
 * Whether the text in front of this offset has the character at its end. Closers of
 * the same kind may stand between: in `{"a":{"b":"c}"}` the brace of the text may close
 * the inner object, and the one behind it the outer one. A comma in front of such a
 * closer is a trailing one.
 */
export const endsInTextBefore = (
  input: string,
  offset: number,
  char: string,
): boolean => {
  let end = offset;
  let hasCloser = false;
  for (;;) {
    const found = input.charAt(end - 1);
    if (found === char && CLOSERS.includes(char)) hasCloser = true;
    else if (!isSpace(found) && !(found === "," && hasCloser)) break;
    end -= 1;
  }
  return lastInText(input, end) === char;
};
