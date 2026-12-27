/**
 * One check for each kind of edit that adds no container. A check says where
 * the edit may stand and what it may write, from the verifier's own reading of
 * the original. An edit that has no check here, and is not in the closed list
 * of `structureChanges.ts`, is rejected.
 */
import type { SyntaxEdit, SyntaxEditKind } from "../../domain/repair";
import type { SourcePiece, SourcePieceKind } from "./sourceReader";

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

/** Changes both quotes of one text in single quotes, and nothing between them. */
export const isQuotePair = (
  originalText: string,
  edits: readonly SyntaxEdit[],
  { endOffset, kind, startOffset }: SourcePiece,
): boolean =>
  kind === "string" &&
  originalText.charAt(startOffset) === "'" &&
  edits.length === 2 &&
  covers(edits[0], startOffset, startOffset + 1) &&
  covers(edits[1], endOffset - 1, endOffset) &&
  edits.every(
    (edit) => isOnly(edit, "single-quote-delimiters") && edit.replacement === '"',
  );
