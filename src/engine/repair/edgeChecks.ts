/**
 * The verifier's check for a separator or closer that may stand just inside the quotes
 * of a text, as in `{"age:" 30}`. It reads the repaired text, where every text has
 * double quotes, and shares nothing with the search.
 */
import type { SourcePiece } from "./sourceReader";
import { isStructureChar } from "./sourceReader";

/** Who wrote a piece of the repaired text. */
export type PieceOrigin =
  /** An edit, where the original has nothing in its place. */
  | "added"
  /** The original, or an edit that writes a separator in another way. */
  | "kept";

type Edge = "first" | "last";

/** As long as the longest escape. */
const ESCAPE_LENGTH = 6;

/** A letter or digit at the edge, and no escape near it. That is true for most texts. */
const isPlainEdge = (
  text: string,
  { endOffset, startOffset }: SourcePiece,
  edge: Edge,
): boolean => {
  const near =
    edge === "first"
      ? text.slice(startOffset + 1, startOffset + 2)
      : text.slice(
          Math.max(startOffset + 1, endOffset - 1 - ESCAPE_LENGTH),
          endOffset - 1,
        );
  return /^[^\\]*[A-Za-z0-9]$/u.test(near);
};

/**
 * Whether the text has this character of structure at the edge, as it is read and
 * without its spaces. Other forms of it, such as the full-width ones, count as well.
 */
const hasAtEdge = (
  text: string,
  piece: SourcePiece,
  edge: Edge,
  isWanted: (char: string) => boolean,
): boolean => {
  if (isPlainEdge(text, piece, edge)) return false;
  const inner = String(
    JSON.parse(text.slice(piece.startOffset, piece.endOffset)),
  ).trim();
  const char = inner.charAt(edge === "first" ? 0 : inner.length - 1);
  return isWanted(char.normalize("NFKC"));
};

/** Takes the pieces of the repaired text in their order. */
export const createEdgeWatch = (repairedText: string) => {
  /** The text that was read last, while only edits and closers of one kind follow it. */
  let last: SourcePiece | null = null;
  let closer = "";
  /** What edits added since the last piece of the original. */
  const added = new Set<string>();
  const isAdded = (char: string): boolean => added.has(char);
  let isClear = true;

  return {
    /** Whether no edit added what a text beside it has at its edge. */
    isClear: () => isClear,
    note(piece: SourcePiece, origin: PieceOrigin): void {
      const { kind } = piece;
      if (origin === "added" && isStructureChar(kind)) {
        if (
          last !== null &&
          (closer === "" || closer === kind) &&
          hasAtEdge(repairedText, last, "last", (char) => char === kind)
        ) {
          isClear = false;
        }
        added.add(kind);
        return;
      }

      if (kind === "string") {
        if (added.size > 0 && hasAtEdge(repairedText, piece, "first", isAdded)) {
          isClear = false;
        }
        last = piece;
        closer = "";
      } else if ((kind === "}" || kind === "]") && (closer === "" || closer === kind)) {
        closer = kind;
      } else {
        last = null;
      }
      added.clear();
    },
  };
};
