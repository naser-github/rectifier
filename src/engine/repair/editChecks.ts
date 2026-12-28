/**
 * One check for each kind of edit that adds no container. A check says where
 * the edit may stand and what it may write, from the verifier's own reading of
 * the original. An edit that has no check here, and is not in the closed list
 * of `structureChanges.ts`, is rejected.
 */
import type { RepairAssumption, SyntaxEdit, SyntaxEditKind } from "../../domain/repair";
import type { SourcePiece, SourcePieceKind, TextRange } from "./sourceReader";
import {
  createOriginalReader,
  findFenceLines,
  HARD_SPACE,
  jsonNumberOf,
  START_MARK,
} from "./sourceReader";

/** Where an edit stands. The pieces are those of the original text. */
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
  readonly fits: (place: Place, text: string) => boolean;
}

const isKind = (
  piece: SourcePiece | null,
  ...kinds: readonly SourcePieceKind[]
): boolean => piece !== null && kinds.includes(piece.kind);

export const isScalar = (piece: SourcePiece | null): boolean =>
  isKind(piece, "string", "number", "literal", "loose-number");
const startsValue = (piece: SourcePiece | null): boolean =>
  isScalar(piece) || isKind(piece, "{", "[");
const endsValue = (piece: SourcePiece | null): boolean =>
  isScalar(piece) || isKind(piece, "}", "]");

/**
 * A name proves its place only with its own colon, or with what stands for one. A
 * bare name has its colon, but proves nothing: in `10 px: 2` it may be a unit.
 */
const isName = (piece: SourcePiece | null, after: SourcePiece | null): boolean =>
  isKind(piece, "string") && isKind(after, ":", "=");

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
        (startsValue(next) ||
          (isKind(next, ",", ";") && startsValue(afterNext)) ||
          (isKind(next, ",") && isKind(afterNext, "bare-name")))
      );
    },
    text: /^[\]}]+/u,
  },
  /**
   * Behind a value, in front of the closer of an outer container. The last closer
   * that it writes is of the other kind: one of the same kind is not missing here.
   */
  "missing-inner-delimiter": {
    fits: (place, text) =>
      isRightAfter(place) &&
      endsValue(place.previous) &&
      isKind(place.next, "}", "]") &&
      !text.endsWith(place.next?.kind ?? ""),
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
   * colon proves where the comma belongs. Beside a number that changes, the comma
   * could also stand for a sum or split one number.
   */
  "missing-comma": {
    fits: (place) =>
      isRightAfter(place) &&
      endsValue(place.previous) &&
      !isKind(place.previous, "loose-number") &&
      !isKind(place.next, "loose-number") &&
      (place.container === "{"
        ? isName(place.next, place.afterNext)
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

interface Replacement {
  readonly of: SourcePieceKind;
  readonly text: string;
  readonly fits: (place: Omit<Place, "endOfText" | "offset">) => boolean;
}

/** Each takes the place of exactly one separator. */
const REPLACEMENTS: Readonly<Partial<Record<SyntaxEditKind, Replacement>>> = {
  /**
   * Behind another comma, in an object. In a list an item may be lost there. The
   * first comma behind a property is never extra.
   */
  "extra-comma": {
    fits: ({ container, next, previous }) =>
      container === "{" &&
      isKind(previous, ",") &&
      isKind(next, ",", "}", "string", "bare-name"),
    of: ",",
    text: "",
  },
  /** Behind the whole input. */
  "final-semicolon": {
    fits: ({ container, next, previous }) =>
      container === undefined && endsValue(previous) && next === null,
    of: ";",
    text: "",
  },
  /**
   * After a complete value, in front of an existing closer. In an object extra
   * commas may stand between. The caller checks that nothing else does.
   */
  "trailing-comma": {
    fits: ({ container, next, previous }) =>
      endsValue(previous) &&
      (isKind(next, "}", "]") || (container === "{" && isKind(next, ","))),
    of: ",",
    text: "",
  },
  /** Between a name and its value. */
  "wrong-colon": {
    fits: ({ container, next, previous }) =>
      container === "{" && isKind(previous, "string", "bare-name") && startsValue(next),
    of: "=",
    text: ":",
  },
  /** Between two complete items, or in front of a name with its own colon. */
  "wrong-comma": {
    fits: ({ afterNext, container, next, previous }) =>
      endsValue(previous) &&
      (container === "{" ? isName(next, afterNext) : startsValue(next)),
    of: ";",
    text: ",",
  },
};

/** Whether the edit writes one separator in the right way, or removes it. */
export const isSeparatorChange = (
  edit: SyntaxEdit,
  piece: SourcePiece,
  place: Omit<Place, "endOfText" | "offset">,
): boolean => {
  const [kind] = edit.kinds;
  const change = kind === undefined ? undefined : REPLACEMENTS[kind];
  return (
    change !== undefined &&
    edit.kinds.length === 1 &&
    edit.replacement === change.text &&
    piece.kind === change.of &&
    covers(edit, piece.startOffset, piece.endOffset) &&
    change.fits(place)
  );
};

export const QUOTES = "\"'`\u2018\u2019\u201a\u201b\u201c\u201d\u201e\u201f";
const SEPARATORS = "{}[]:,;=";

/**
 * Whether a text is surely one text, although other quotes than its own stand in
 * it. In 'a","b' and in 'a" 1 "b' they may be the ends of two texts: one stands
 * beside a separator, or two have only values and separators between them, if
 * anything. An escaped quote never is an end. `${` in backticks is code.
 */
export const isOneText = (
  originalText: string,
  { endOffset, startOffset }: TextRange,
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
      if (quoteEnd !== undefined && isOnlyData(originalText.slice(quoteEnd, at))) {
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

/** Values and structure, nothing, or only spaces. */
const isOnlyData = (text: string): boolean => {
  const start = text.trimStart();
  // Most text is something else, and its first letter says so.
  if (start !== "" && !"+-.0123456789tfn".includes(start.charAt(0))) return false;

  // The reader knows only the spaces of JSON.
  const readPiece = createOriginalReader(start.replace(/\s/gu, " "));
  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (isKind(piece, "string", "comment", "broken")) return false;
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
  if (isFirstDouble === isSecondDouble) return true;
  // The end of an assumed text is not certain, so mixed quotes prove nothing.
  if (previous.assumed !== undefined || piece.assumed !== undefined) return false;
  return isOneText(originalText, isFirstDouble ? previous : piece);
};

/**
 * Whether this edit takes out characters that hold no data, and stands where they
 * surely hold none. The neighbours are the pieces of the original around it.
 */
export const isOuterChange = (
  originalText: string,
  edit: SyntaxEdit,
  previous: SourcePiece | null,
  next: SourcePiece | null,
): boolean => {
  if (edit.kinds.length !== 1) return false;
  const source = originalText.slice(edit.startOffset, edit.endOffset);
  switch (edit.kinds[0]) {
    case "byte-order-mark":
      return edit.startOffset === 0 && source === START_MARK && edit.replacement === "";
    case "code-fence":
      return (
        edit.replacement === "" &&
        (findFenceLines(originalText) ?? []).some((line) => isRange(edit, line))
      );
    case "non-breaking-space":
      return (
        source === HARD_SPACE &&
        edit.replacement === " " &&
        // A comma, a value, or a part of a number may be missing there.
        !(endsValue(previous) && (startsValue(next) || isKind(next, "bare-name"))) &&
        !isKind(previous, ",", ";") &&
        !isKind(next, ",", ";") &&
        !(isKind(previous, "{", "[") && isKind(next, "}", "]"))
      );
    default:
      return false;
  }
};

const isRange = (edit: SyntaxEdit, { endOffset, startOffset }: TextRange): boolean =>
  covers(edit, startOffset, endOffset);

/**
 * Whether this one edit writes a bare name or a loose number as JSON does. The
 * reader has proved the form, and what is written is compared character by character.
 */
export const isFormChange = (
  originalText: string,
  edit: SyntaxEdit,
  piece: SourcePiece,
  container: Place["container"],
): boolean => {
  if (!covers(edit, piece.startOffset, piece.endOffset)) return false;
  const source = originalText.slice(piece.startOffset, piece.endOffset);
  return piece.kind === "bare-name"
    ? isOnly(edit, "unquoted-name") &&
        container === "{" &&
        edit.replacement === `"${source}"`
    : piece.kind === "loose-number" &&
        isOnly(edit, "number-form") &&
        edit.replacement === jsonNumberOf(source);
};

const QUOTE_KINDS: ReadonlyMap<string, SyntaxEditKind> = new Map([
  ["'", "single-quote-delimiters"],
  ["`", "other-quote-delimiters"],
  ["\u2018", "other-quote-delimiters"],
  ["\u201c", "other-quote-delimiters"],
]);

/**
 * The kind of an edit that writes one character, or one escape, of a text in the way
 * that JSON needs. Null for every other edit.
 */
const textChangeKindOf = (
  originalText: string,
  quote: string,
  edit: SyntaxEdit,
): SyntaxEditKind | null => {
  const source = originalText.slice(edit.startOffset, edit.endOffset);
  if (quote !== '"' && source === '"' && edit.replacement === '\\"') {
    return "unescaped-double-quote";
  }
  if (quote === "'" && source === "\\'" && edit.replacement === "'") {
    return "escaped-single-quote";
  }
  return source.length === 1 &&
    source < " " &&
    // A line break is never a safe change.
    source !== "\n" &&
    source !== "\r" &&
    edit.replacement === JSON.stringify(source).slice(1, -1)
    ? "control-character"
    : null;
};

/**
 * Whether an edit inside an assumed piece has exactly one kind, and the right one.
 * What a safe change of a text explains is that change, also here. All else is what
 * the assumption writes, and its check says whether that is right.
 */
export const hasKindInside = (
  originalText: string,
  edit: SyntaxEdit,
  { endOffset, kind, startOffset }: RepairAssumption,
): boolean => {
  const quote = originalText.charAt(startOffset);
  const isQuote =
    edit.replacement === '"' &&
    (covers(edit, startOffset, startOffset + 1) ||
      covers(edit, endOffset - 1, endOffset));
  const safeKind =
    (isQuote ? QUOTE_KINDS.get(quote) : undefined) ??
    textChangeKindOf(originalText, quote, edit);
  return isOnly(edit, safeKind ?? kind);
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
      edit.kinds[0] === textChangeKindOf(originalText, quote, edit),
  );
};
