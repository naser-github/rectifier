/**
 * The verifier's own reader. It shares no code with the search (`tokenizer.ts`,
 * `scan.ts`, `lexemes.ts`, `textBounds.ts`), so that one mistake cannot both
 * create a wrong repair and approve it. Do not import from them here.
 *
 * It gives one piece at a time and keeps none. What it does not know is
 * "broken", and no repair may hold or touch a broken piece.
 */
export type StructureChar = "{" | "}" | "[" | "]" | ":" | ",";

export type SourcePieceKind =
  | StructureChar
  /** Also `=>`. Like `;` it is no JSON, but an edit may write what it stands for. */
  | "="
  | ";"
  /** A text with its quotes. */
  | "string"
  | "number"
  /** true, false or null. */
  | "literal"
  | "comment"
  | "broken";

export interface SourcePiece {
  readonly kind: SourcePieceKind;
  readonly startOffset: number;
  readonly endOffset: number;
}

/** Gives the next piece, or null at the end of the text. */
export type SourceReader = () => SourcePiece | null;

const LITERALS = ["true", "false", "null"];

/** Other quotes that may stand around a text, each with its closing one. */
const CLOSING_MARKS: ReadonlyMap<string, string> = new Map([
  ["`", "`"],
  ["\u2018", "\u2019"],
  ["\u201c", "\u201d"],
]);

export const isStructureChar = (char: string): char is StructureChar =>
  char === "{" ||
  char === "}" ||
  char === "[" ||
  char === "]" ||
  char === ":" ||
  char === ",";

const isSpace = (char: string): boolean =>
  char === " " || char === "\n" || char === "\r" || char === "\t";

/** What may stand directly after a number or a word. The end of the text too. */
const isBoundary = (char: string): boolean =>
  char === "" ||
  isSpace(char) ||
  isStructureChar(char) ||
  char === "=" ||
  char === ";" ||
  char === '"' ||
  char === "'" ||
  char === "/" ||
  char === "#";

export const createSourceReader = (text: string): SourceReader => {
  let position = 0;

  const skipDigits = (from: number): number => {
    let at = from;
    while (text.charAt(at) >= "0" && text.charAt(at) <= "9") at += 1;
    return at;
  };

  /** The end of a JSON number, or null when it is not a complete one. */
  const endOfNumber = (start: number): number | null => {
    const whole = text.charAt(start) === "-" ? start + 1 : start;
    let end = skipDigits(whole);
    if (end === whole || (text.charAt(whole) === "0" && end > whole + 1)) return null;

    if (text.charAt(end) === ".") {
      const fraction = end + 1;
      end = skipDigits(fraction);
      if (end === fraction) return null;
    }
    if (text.charAt(end) === "e" || text.charAt(end) === "E") {
      const sign = text.charAt(end + 1);
      const exponent = end + (sign === "+" || sign === "-" ? 2 : 1);
      end = skipDigits(exponent);
      if (end === exponent) return null;
    }
    return isBoundary(text.charAt(end)) ? end : null;
  };

  const endOfText = (start: number): number | null => {
    const quote = text.charAt(start);
    for (let at = start + 1; at < text.length; at += 1) {
      const char = text.charAt(at);
      if (char === quote) return at + 1;
      // The character after a backslash never ends the text.
      if (char === "\\") at += 1;
    }
    return null;
  };

  /**
   * The end of a text in curly quotes or backticks. The first of its own quotes
   * must close it, on the same line, with a space, structure or the end behind
   * it. In any other case the end is not certain.
   */
  const endOfMarkedText = (start: number, closing: string): number | null => {
    const opening = text.charAt(start);
    for (let at = start + 1; at < text.length; at += 1) {
      const char = text.charAt(at);
      if (char === "\n" || char === "\r") return null;
      if (char !== opening && char !== closing) continue;

      const after = text.charAt(at + 1);
      const isEnd =
        after === "" ||
        isSpace(after) ||
        isStructureChar(after) ||
        after === ";" ||
        after === "=";
      return char === closing && isEnd ? at + 1 : null;
    }
    return null;
  };

  /** The end of a comment, or null when nothing ends it. */
  const endOfComment = (start: number): number | null => {
    if (text.startsWith("/*", start)) {
      const mark = text.indexOf("*/", start + 2);
      return mark === -1 ? null : mark + 2;
    }
    let at = start;
    while (at < text.length && text.charAt(at) !== "\n" && text.charAt(at) !== "\r") {
      at += 1;
    }
    return at;
  };

  const endOfBroken = (start: number): number => {
    let at = start + 1;
    while (!isBoundary(text.charAt(at))) at += 1;
    return at;
  };

  const piece = (
    kind: SourcePieceKind,
    startOffset: number,
    end: number | null,
    // A text or a comment without its end takes the rest of the input.
    brokenEnd: number = text.length,
  ): SourcePiece => {
    position = end ?? brokenEnd;
    return { endOffset: position, kind: end === null ? "broken" : kind, startOffset };
  };

  return () => {
    while (isSpace(text.charAt(position))) position += 1;
    if (position >= text.length) return null;

    const start = position;
    const char = text.charAt(start);

    if (isStructureChar(char) || char === ";") return piece(char, start, start + 1);
    if (char === "=") {
      return piece(char, start, start + (text.charAt(start + 1) === ">" ? 2 : 1));
    }
    if (char === '"' || char === "'") return piece("string", start, endOfText(start));
    const closing = CLOSING_MARKS.get(char);
    if (closing !== undefined) {
      const end = endOfMarkedText(start, closing);
      return piece("string", start, end, endOfBroken(start));
    }
    if (char === "#" || text.startsWith("//", start) || text.startsWith("/*", start)) {
      return piece("comment", start, endOfComment(start));
    }
    if (char === "-" || (char >= "0" && char <= "9")) {
      return piece("number", start, endOfNumber(start), endOfBroken(start));
    }

    const end = endOfBroken(start);
    const isLiteral = LITERALS.includes(text.slice(start, end));
    return piece("literal", start, isLiteral ? end : null, end);
  };
};
