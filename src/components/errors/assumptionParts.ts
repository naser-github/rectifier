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

const growthOf = ({ endOffset, replacement, startOffset }: SyntaxEdit): number =>
  replacement.length - (endOffset - startOffset);

/**
 * The same for an assumption about the whole input. It can hold a million edits, and
 * only a few stand outside it, so it is cut out of the repaired text.
 */
const wholeTextAfter = (
  input: string,
  { edits, repairedText }: Pick<RepairCandidate, "edits" | "repairedText">,
  assumption: RepairAssumption,
): string => {
  const { endOffset, startOffset } = assumption;
  let start = startOffset;
  for (const edit of edits) {
    if (edit.startOffset >= startOffset) break;
    start += growthOf(edit);
  }
  let end = repairedText.length - (input.length - endOffset);
  for (let index = edits.length - 1; index >= 0; index -= 1) {
    const edit = edits[index];
    if (edit === undefined || edit.startOffset < endOffset) break;
    if (isEditOf(assumption, edit)) break;
    end -= growthOf(edit);
  }
  return repairedText.slice(start, end);
};

/** The range of the assumption with all its edits, which are in order. */
export const textAfter = (
  input: string,
  candidate: Pick<RepairCandidate, "edits" | "repairedText">,
  assumption: RepairAssumption,
): string => {
  const { endOffset, kind, startOffset } = assumption;
  if (kind === "documents-to-array" || kind === "missing-outer-braces") {
    return wholeTextAfter(input, candidate, assumption);
  }
  const { edits } = candidate;
  let after = "";
  let at = startOffset;
  for (let index = findEdit(edits, startOffset); ; index += 1) {
    const edit = edits[index];
    if (edit === undefined || edit.startOffset > endOffset) break;
    if (edit.endOffset > endOffset) break;
    // At the edges, as with a missing comma, another change may stand.
    const isAtEdge =
      edit.type === "insert" &&
      (edit.startOffset === startOffset || edit.startOffset === endOffset);
    if (isAtEdge && !isEditOf(assumption, edit)) continue;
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
