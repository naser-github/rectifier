/**
 * One check for each kind of edit that adds no container. A check says where
 * the edit may stand and what it may write, from the verifier's own reading of
 * the original. An edit that has no check here, and is not in the closed list
 * of `structureChanges.ts`, is rejected.
 */
import type { SyntaxEdit, SyntaxEditKind } from "../../domain/repair";
import type { SourcePiece, SourcePieceKind } from "./sourceReader";
import { createSourceReader } from "./sourceReader";

/** Where an insertion stands. The pieces are those of the original text. */
export interface Place {
  readonly offset: number;
  readonly previous: SourcePiece | null;
  readonly next: SourcePiece | null;
  readonly afterNext: SourcePiece | null;
  readonly endOfText: number;
  /** What is open in the repaired text, after the insertions before this one. */
  readonly container: "{" | "[" | undefined;
}

interface Insertion {
  /** What this kind writes. It is matched at the start of the text that is left. */
  readonly text: RegExp;
  readonly fits: (place: Place) => boolean;
}

const isKind = (
  piece: SourcePiece | null,
  ...kinds: readonly SourcePieceKind[]
): boolean => piece !== null && kinds.includes(piece.kind);

export const isScalar = (piece: SourcePiece | null): boolean =>
  isKind(piece, "string", "number", "literal");
const startsValue = (piece: SourcePiece | null): boolean =>
  isScalar(piece) || isKind(piece, "{", "[");
const endsValue = (piece: SourcePiece | null): boolean =>
  isScalar(piece) || isKind(piece, "}", "]");

const isRightAfter = ({ offset, previous }: Place): boolean =>
  previous?.endOffset === offset;

/** Two scalars with nothing between them may be one broken value. */
const areTouching = ({ next, previous }: Place): boolean =>
  isScalar(previous) && isScalar(next) && previous?.endOffset === next?.startOffset;

export const INSERTIONS: Readonly<Partial<Record<SyntaxEditKind, Insertion>>> = {
  /**
   * Between two values, or at the very end. So it never stands in an empty
   * container, in front of another closer, or before a trailing comma.
   */
  "missing-closing-delimiter": {
    fits: (place) => {
      const { afterNext, endOfText, next, offset, previous } = place;
      if (!endsValue(previous)) return false;
      if (next === null) return offset === endOfText;
      return (
        isRightAfter(place) &&
        (startsValue(next) || (isKind(next, ",") && startsValue(afterNext)))
      );
    },
    text: /^[\]}]+/u,
  },
  /** Between a name and its value. */
  "missing-colon": {
    fits: (place) =>
      isRightAfter(place) &&
      place.container === "{" &&
      isKind(place.previous, "string") &&
      startsValue(place.next) &&
      !areTouching(place),
    text: /^:/u,
  },
  /**
   * Between two complete values. In an object, only a name that has its own
   * colon proves where the comma belongs.
   */
  "missing-comma": {
    fits: (place) =>
      isRightAfter(place) &&
      endsValue(place.previous) &&
      (place.container === "{"
        ? isKind(place.next, "string") && isKind(place.afterNext, ":")
        : place.container === "[" && startsValue(place.next) && !areTouching(place)),
    text: /^,/u,
  },
};

const isOnly = ({ kinds }: SyntaxEdit, kind: SyntaxEditKind): boolean =>
  kinds.length === 1 && kinds[0] === kind;

const covers = (
  edit: SyntaxEdit | undefined,
  startOffset: number,
  endOffset: number,
): boolean => edit?.startOffset === startOffset && edit.endOffset === endOffset;

/** Removes one comma after a complete value, in front of an existing closer. */
export const isTrailingComma = (
  edit: SyntaxEdit,
  piece: SourcePiece,
  previous: SourcePiece | null,
  next: SourcePiece | null,
): boolean =>
  isOnly(edit, "trailing-comma") &&
  edit.replacement === "" &&
  isKind(piece, ",") &&
  covers(edit, piece.startOffset, piece.endOffset) &&
  endsValue(previous) &&
  isKind(next, "}", "]");

const QUOTES = "\"'`\u2018\u2019\u201a\u201b\u201c\u201d\u201e\u201f";
const SEPARATORS = "{}[]:,;=";

/**
 * Whether a text is surely one text, although other quotes than its own stand in
 * it. In 'a","b' and in 'a" 1 "b' they may be the ends of two texts: one stands
 * beside a separator, or two have at most values between them. An escaped quote
 * never is an end. `${` in backticks is code.
 */
const isOneText = (
  originalText: string,
  { endOffset, startOffset }: SourcePiece,
): boolean => {
  const outer = originalText.charAt(startOffset);
  /** The last character that is not a space. Empty at the start. */
  let before = "";
  let isAfterQuote = false;
  let quoteEnd: number | undefined;

  for (let at = startOffset + 1; at < endOffset - 1; at += 1) {
    const char = originalText.charAt(at);
    if (/\s/u.test(char)) continue;
    if (outer === "`" && originalText.startsWith("${", at)) return false;

    const isQuote = char !== outer && QUOTES.includes(char);
    if (isAfterQuote && SEPARATORS.includes(char)) return false;
    if (isQuote) {
      if (before !== "" && SEPARATORS.includes(before)) return false;
      if (quoteEnd !== undefined && isOnlyScalars(originalText.slice(quoteEnd, at))) {
        return false;
      }
      quoteEnd = at + 1;
    }

    before = char;
    isAfterQuote = isQuote;
    // The next character belongs to the escape.
    if (char === "\\") at += 1;
  }
  return true;
};

/** Also for nothing, or only spaces. */
const isOnlyScalars = (text: string): boolean => {
  const start = text.trimStart();
  // Most text is something else, and its first letter says so.
  if (start !== "" && !"-0123456789tfn".includes(start.charAt(0))) return false;

  // The reader knows only the spaces of JSON.
  const readPiece = createSourceReader(start.replace(/\s/gu, " "));
  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (!isKind(piece, "number", "literal")) return false;
  }
  return true;
};

/**
 * Whether two neighbours can be read as they stand. When nothing separates a text
 * in double quotes from one in other quotes, the quotes are mixed, and the first
 * must surely be one text as well.
 */
export const areClearNeighbours = (
  originalText: string,
  previous: SourcePiece | null,
  piece: SourcePiece,
): boolean => {
  if (previous?.kind !== "string" || piece.kind !== "string") return true;
  const [isFirstDouble, isSecondDouble] = [previous, piece].map(
    ({ startOffset }) => originalText.charAt(startOffset) === '"',
  );
  return (
    isFirstDouble === isSecondDouble ||
    isOneText(originalText, isFirstDouble ? previous : piece)
  );
};

const QUOTE_KINDS: ReadonlyMap<string, SyntaxEditKind> = new Map([
  ["'", "single-quote-delimiters"],
  ["`", "other-quote-delimiters"],
  ["\u2018", "other-quote-delimiters"],
  ["\u201c", "other-quote-delimiters"],
]);

/** One character, or one escape, that a text writes in another way. */
const isTextChange = (
  originalText: string,
  quote: string,
  edit: SyntaxEdit,
): boolean => {
  const source = originalText.slice(edit.startOffset, edit.endOffset);
  switch (edit.kinds[0]) {
    case "unescaped-double-quote":
      return quote !== '"' && source === '"' && edit.replacement === '\\"';
    case "escaped-single-quote":
      return quote === "'" && source === "\\'" && edit.replacement === "'";
    case "control-character":
      return (
        source.length === 1 &&
        source < " " &&
        // A line break is never a safe change.
        source !== "\n" &&
        source !== "\r" &&
        edit.replacement === JSON.stringify(source).slice(1, -1)
      );
    default:
      return false;
  }
};

/**
 * Whether these edits, all inside one text, change both of its other quotes and
 * nothing else than what JSON needs between them. The caller still compares what
 * the text means before and after.
 */
export const isTextRewrite = (
  originalText: string,
  edits: readonly SyntaxEdit[],
  piece: SourcePiece,
): boolean => {
  if (piece.kind !== "string") return false;
  const start = piece.startOffset;
  const end = piece.endOffset;
  const quote = originalText.charAt(start);
  const quoteKind = QUOTE_KINDS.get(quote);

  if (quoteKind !== undefined) {
    const [first] = edits;
    const last = edits.at(-1);
    if (
      edits.length < 2 ||
      !covers(first, start, start + 1) ||
      !covers(last, end - 1, end) ||
      ![first, last].every(
        (edit) => edit?.replacement === '"' && isOnly(edit, quoteKind),
      ) ||
      !isOneText(originalText, piece)
    ) {
      return false;
    }
  }

  return (quoteKind === undefined ? edits : edits.slice(1, -1)).every(
    (edit) =>
      edit.kinds.length === 1 &&
      edit.startOffset > start &&
      edit.endOffset < end &&
      isTextChange(originalText, quote, edit),
  );
};
