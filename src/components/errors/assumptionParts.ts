/** What the assumption box shows, from the same edits that a repair applies. */
import type {
  RepairAssumption,
  RepairCandidate,
  SyntaxEdit,
} from "../../domain/repair";
import { showWhitespace } from "./diffParts";

/** Whether the edit writes what the assumption means. */
export const isEditOf = (
  { endOffset, kind, startOffset }: RepairAssumption,
  edit: SyntaxEdit,
): boolean =>
  edit.kinds.includes(kind) &&
  edit.startOffset >= startOffset &&
  edit.endOffset <= endOffset;

/** The index of the first edit at or after the offset. The edits are in order. */
const findEdit = (edits: readonly SyntaxEdit[], offset: number): number => {
  let low = 0;
  let high = edits.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((edits[middle]?.startOffset ?? 0) < offset) low = middle + 1;
    else high = middle;
  }
  return low;
};

/** How far the repaired text is ahead of the input in front of each edit, and at the end. */
const findShifts = (edits: readonly SyntaxEdit[]): Int32Array => {
  const shifts = new Int32Array(edits.length + 1);
  let shift = 0;
  edits.forEach(({ endOffset, replacement, startOffset }, index) => {
    shift += replacement.length - (endOffset - startOffset);
    shifts[index + 1] = shift;
  });
  return shifts;
};
/** A page shows a hundred assumptions of one repair, which can have a million edits. */
const knownShifts = new WeakMap<readonly SyntaxEdit[], Int32Array>();

/** With more edits than this, joining the text piece by piece makes the page wait. */
const MANY_EDITS = 1_000;

/** The range of the assumption with all its edits, which are in order. */
export const textAfter = (
  input: string,
  { edits, repairedText }: Pick<RepairCandidate, "edits" | "repairedText">,
  assumption: RepairAssumption,
): string => {
  const { endOffset, startOffset } = assumption;
  const isInside = (edit: SyntaxEdit | undefined): boolean => {
    if (edit === undefined || edit.endOffset > endOffset) return false;
    // At the edges, as with a missing comma, another change may stand.
    const isAtEdge =
      edit.type === "insert" &&
      (edit.startOffset === startOffset || edit.startOffset === endOffset);
    return !isAtEdge || isEditOf(assumption, edit);
  };
  let first = findEdit(edits, startOffset);
  let behind = findEdit(edits, endOffset + 1);
  while (first < behind && !isInside(edits[first])) first += 1;
  while (behind > first && !isInside(edits[behind - 1])) behind -= 1;

  if (behind - first > MANY_EDITS) {
    const shifts = knownShifts.get(edits) ?? findShifts(edits);
    knownShifts.set(edits, shifts);
    return repairedText.slice(
      startOffset + (shifts[first] ?? 0),
      endOffset + (shifts[behind] ?? 0),
    );
  }

  let after = "";
  let at = startOffset;
  for (const edit of edits.slice(first, behind)) {
    after += input.slice(at, edit.startOffset) + edit.replacement;
    at = edit.endOffset;
  }
  return after + input.slice(at, endOffset);
};

/**
 * What shows nothing, looks like a space, or turns the text around. Not the joiners
 * and variation selectors, which emoji and some scripts need.
 */
const INVISIBLE =
  /(?! |\u200c|\u200d|[\ufe00-\ufe0f])[\p{Cc}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/** An empty character stands for the start or the end of the text. */
const isEdge = (char: string): boolean => char === "" || "\"'\r\n".includes(char);

/**
 * Makes everything visible that a reader would miss: spaces where text ends, tabs,
 * line breaks and invisible characters. Spaces between words stay as they are.
 */
export const showHidden = (text: string): string =>
  text
    // At the start or end of the text, of a line, or of what stands in quotes. Each
    // run of spaces is read once: a pattern that looks for its end starts again at
    // every space.
    .replace(/ +/gu, (found, at: number) =>
      isEdge(text.charAt(at - 1)) || isEdge(text.charAt(at + found.length))
        ? showWhitespace(found)
        : found,
    )
    .replace(/\r\n|[\r\n\t\u00a0\ufeff]/gu, showWhitespace)
    .replace(INVISIBLE, (found) =>
      found === "\n"
        ? found
        : `[U+${(found.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`,
    );
