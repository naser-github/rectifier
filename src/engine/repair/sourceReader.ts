/**
 * The verifier's own reader. It shares no code with the search (`tokenizer.ts`,
 * `scan.ts`, `lexemes.ts`, `textBounds.ts`), so that one mistake cannot both
 * create a wrong repair and approve it. Do not import from them here.
 *
 * It gives one piece at a time and keeps none. What it does not know is
 * "broken", and no repair may hold or touch a broken piece. `createOriginalReader`
 * also knows the few forms that a repair may write in another way.
 */
import type { RepairAssumption } from "../../domain/repair";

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
  | "broken"
  /** A name without quotes, in front of its colon. Only in an original text. */
  | "bare-name"
  /** `.5`, `-.5` or `+1`. Only in an original text. */
  | "loose-number";

/** What a declared assumption makes of its range. */
export interface AssumedPart {
  readonly assumption: RepairAssumption;
  /** The piece that the range stands for. Null when it is only a space. */
  readonly kind: "literal" | "number" | "string" | null;
  /** All that a repair must write in place of the range. */
  readonly written: string;
}

export interface SourcePiece {
  /** Only when a declared assumption reads this piece. */
  readonly assumed?: AssumedPart;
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

/** U+FEFF, at the start of a text only. */
export const START_MARK = "\ufeff";
/** U+00A0. */
export const HARD_SPACE = "\u00a0";

const isSpace = (char: string): boolean =>
  char === " " || char === "\n" || char === "\r" || char === "\t";

/** By its code, because this is asked for every character of 10 MB. */
const isSpaceAt = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at);
  return code === 32 || code === 10 || code === 13 || code === 9;
};

/** False at the end of the text, where the code is NaN. */
const isDigitAt = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at);
  return code >= 48 && code <= 57;
};

/** What may stand directly after a number or a word. The end of the text too. */
export const isBoundary = (char: string): boolean =>
  char === "" ||
  isSpace(char) ||
  char === HARD_SPACE ||
  isStructureChar(char) ||
  char === "=" ||
  char === ";" ||
  char === '"' ||
  char === "'" ||
  char === "/" ||
  char === "#";

export const startsComment = (text: string, at: number): boolean =>
  text.charAt(at) === "#" || text.startsWith("//", at) || text.startsWith("/*", at);

/** The end of the comment that starts here, or null when nothing ends it. */
export const endOfComment = (text: string, start: number): number | null => {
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

/** The end of the text in straight quotes that starts here, or null without one. */
export const endOfText = (text: string, start: number): number | null => {
  const quote = text.charAt(start);
  for (let at = start + 1; at < text.length; at += 1) {
    const char = text.charAt(at);
    if (char === quote) return at + 1;
    // The character after a backslash never ends the text.
    if (char === "\\") at += 1;
  }
  return null;
};

/** Gives the next assumption, in the order of the text, or null after the last. */
export type AssumptionSource = () => AssumedPart | null;

/**
 * Where a piece starts at the start of an assumption, the assumption says what
 * stands there. One that starts anywhere else, as in the middle of a text, is
 * never read.
 */
export const createSourceReader = (
  text: string,
  readAssumption: AssumptionSource = () => null,
): SourceReader => {
  let position = 0;
  let assumed = readAssumption();

  const skipDigits = (from: number): number => {
    let at = from;
    while (isDigitAt(text, at)) at += 1;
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

  /**
   * The end of a text in curly quotes or backticks. The first of its own quotes
   * must close it, on the same line, with a space, structure, a comment or the end
   * behind it. In any other case the end is not certain.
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
        after === HARD_SPACE ||
        isStructureChar(after) ||
        after === ";" ||
        after === "=" ||
        startsComment(text, at + 1);
      return char === closing && isEnd ? at + 1 : null;
    }
    return null;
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
    while (isSpaceAt(text, position)) position += 1;
    while (assumed?.assumption.startOffset === position) {
      const part = assumed;
      const { endOffset, startOffset } = part.assumption;
      position = endOffset;
      assumed = readAssumption();
      if (part.kind !== null) {
        return { assumed: part, endOffset, kind: part.kind, startOffset };
      }
      while (isSpaceAt(text, position)) position += 1;
    }
    if (position >= text.length) return null;

    const start = position;
    const char = text.charAt(start);

    if (isStructureChar(char) || char === ";") return piece(char, start, start + 1);
    if (char === "-" || isDigitAt(text, start)) {
      const end = endOfNumber(start);
      return piece("number", start, end, end ?? endOfBroken(start));
    }
    if (char === "=") {
      return piece(char, start, start + (text.charAt(start + 1) === ">" ? 2 : 1));
    }
    if (char === '"' || char === "'")
      return piece("string", start, endOfText(text, start));
    const closing = CLOSING_MARKS.get(char);
    if (closing !== undefined) {
      const end = endOfMarkedText(start, closing);
      return piece("string", start, end, endOfBroken(start));
    }
    if (startsComment(text, start)) {
      return piece("comment", start, endOfComment(text, start));
    }
    // Each stands alone, whatever touches it.
    if (char === HARD_SPACE || (char === START_MARK && start === 0)) {
      return piece("broken", start, start + 1);
    }

    const end = endOfBroken(start);
    const isLiteral = LITERALS.includes(text.slice(start, end));
    return piece("literal", start, isLiteral ? end : null, end);
  };
};

export interface TextRange {
  readonly startOffset: number;
  readonly endOffset: number;
}

const endOfSpaces = (text: string, start: number): number => {
  let at = start;
  while (isSpace(text.charAt(at))) at += 1;
  return at;
};

/**
 * The first and the last line of a text that Markdown marks as code, each with its
 * line break. Null when one of them is missing or holds more than its mark.
 */
export const findFenceLines = (
  text: string,
): readonly [first: TextRange, last: TextRange] | null => {
  const start = endOfSpaces(text, text.startsWith(START_MARK) ? 1 : 0);
  if (!text.startsWith("```", start)) return null;
  let at = start + 3;
  if (text.startsWith("json", at)) at += 4;
  while (text.charAt(at) === " " || text.charAt(at) === "\t") at += 1;
  const contentStart = endOfBreak(text, at);

  const trimmed = text.slice(0, endWithoutSpaces(text));
  const end = trimmed.length;
  // Exactly three marks, right behind a line break.
  const lastBreak = Math.max(trimmed.lastIndexOf("\n"), trimmed.lastIndexOf("\r"));
  if (contentStart === at || trimmed.slice(lastBreak + 1) !== "```") return null;
  const contentEnd = text.startsWith("\r\n", lastBreak - 1) ? lastBreak - 1 : lastBreak;

  return contentEnd < contentStart
    ? null
    : [
        { endOffset: contentStart, startOffset: start },
        { endOffset: end, startOffset: contentEnd },
      ];
};

const endOfBreak = (text: string, at: number): number => {
  if (text.startsWith("\r\n", at)) return at + 2;
  return text.charAt(at) === "\n" || text.charAt(at) === "\r" ? at + 1 : at;
};

const endWithoutSpaces = (text: string): number => {
  let end = text.length;
  while (end > 0 && isSpace(text.charAt(end - 1))) end -= 1;
  return end;
};

/** Words that are a value in this or another language, in small letters. */
const VALUE_WORDS = [...LITERALS, "none", "nil", "nan", "undefined", "inf", "infinity"];
const LONGEST_VALUE_WORD = 9;

const isName = (source: string): boolean => {
  if (source.length <= LONGEST_VALUE_WORD) {
    if (VALUE_WORDS.includes(source.toLowerCase())) return false;
  }
  // Nearly every name, and much faster than what follows.
  if (/^[A-Za-z_$][\w$-]*$/u.test(source)) return true;
  if (!/^(?:\p{L}|[_$])/u.test(source)) return false;
  // `for` reads whole characters, also those of two places.
  for (const char of source) {
    if (!/^(?:\p{L}|\p{Nd}|[_$-])$/u.test(char)) return false;
  }
  return true;
};

/** Without its plus sign, or with a zero before its dot, it is a JSON number. */
export const jsonNumberOf = (source: string): string | null => {
  const isNegative = source.startsWith("-");
  const digits = source.startsWith("+") || isNegative ? source.slice(1) : source;
  let written: string | null = null;
  if (source.startsWith("+") && !digits.startsWith("-")) written = digits;
  else if (digits.startsWith(".")) written = `${isNegative ? "-" : ""}0${digits}`;
  if (written === null) return null;

  const piece = createSourceReader(written)();
  return piece?.kind === "number" && piece.endOffset === written.length
    ? written
    : null;
};

/**
 * Reads a text that a repair starts from. It names the broken pieces that have one
 * clear meaning, and steps over the characters around the values that hold no
 * data. Those are no strict JSON, so an edit must cover each of them, and the
 * caller checks each edit.
 */
export const createOriginalReader = (
  text: string,
  readAssumption?: AssumptionSource,
): SourceReader => {
  const readPiece = createSourceReader(text, readAssumption);
  const fenceLines = findFenceLines(text) ?? [];

  const isOutside = ({ endOffset, startOffset }: SourcePiece): boolean => {
    const char = text.charAt(startOffset);
    return (
      char === HARD_SPACE ||
      (char === START_MARK && startOffset === 0) ||
      fenceLines.some(
        (line) => startOffset >= line.startOffset && endOffset <= line.endOffset,
      )
    );
  };

  const nameBroken = (piece: SourcePiece): SourcePiece => {
    const source = text.slice(piece.startOffset, piece.endOffset);
    if (jsonNumberOf(source) !== null) return { ...piece, kind: "loose-number" };

    let after = piece.endOffset;
    for (;;) {
      if (isSpace(text.charAt(after)) || text.charAt(after) === HARD_SPACE) after += 1;
      else if (startsComment(text, after))
        after = endOfComment(text, after) ?? text.length;
      else break;
    }
    const hasColon = text.charAt(after) === ":" || text.charAt(after) === "=";
    return hasColon && isName(source) ? { ...piece, kind: "bare-name" } : piece;
  };

  return () => {
    let piece = readPiece();
    while (piece?.kind === "broken" && isOutside(piece)) piece = readPiece();
    return piece?.kind === "broken" ? nameBroken(piece) : piece;
  };
};
