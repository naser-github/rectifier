import type { RepairVerificationResult, SyntaxEdit } from "../../domain/repair";
import { applySyntaxEdits } from "./applyCandidate";
import { isSameData } from "./fingerprint";
import type { RepairDataToken } from "./tokenizer";
import { iterateRepairTokens } from "./tokenizer";

export const verifyRepairCandidate = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
): RepairVerificationResult => {
  if (
    !areWellFormed(originalText, edits) ||
    applySyntaxEdits(originalText, edits) !== repairedText
  ) {
    return rejected("edits-do-not-match-candidate", false);
  }

  if (!isStrictJson(repairedText)) {
    return rejected("candidate-is-not-strict-json", true);
  }

  const { isOverlapping, isSame } = compareData(originalText, repairedText, edits);

  if (isOverlapping) {
    return rejected("syntax-edit-overlaps-protected-data", true);
  }

  if (!isSame) {
    return rejected("data-fingerprint-changed", false);
  }

  return {
    dataPreserved: true,
    exactSourcePreserved: true,
    result: "verified",
  };
};

const byStartOffset = (first: SyntaxEdit, second: SyntaxEdit): number =>
  first.startOffset - second.startOffset;

/** Every edit is inside the text and no two edits touch the same character. */
const areWellFormed = (input: string, edits: readonly SyntaxEdit[]): boolean => {
  let previousEnd = 0;

  return [...edits].sort(byStartOffset).every((edit) => {
    const isValid =
      Number.isInteger(edit.startOffset) &&
      Number.isInteger(edit.endOffset) &&
      edit.startOffset >= previousEnd &&
      edit.endOffset >= edit.startOffset &&
      edit.endOffset <= input.length;

    previousEnd = edit.endOffset;

    return isValid;
  });
};

function* dataTokens(text: string): Generator<RepairDataToken, void> {
  for (const token of iterateRepairTokens(text)) {
    if (token.kind !== "syntax") yield token;
  }
}

/**
 * Reads the data of both texts side by side, so no list of it is held. Data and
 * sorted edits both run left to right, so one pass is enough.
 */
const compareData = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
): { readonly isOverlapping: boolean; readonly isSame: boolean } => {
  const sortedEdits = [...edits].sort(byStartOffset);
  const repaired = dataTokens(repairedText);
  let index = 0;
  let isSame = true;

  for (const token of dataTokens(originalText)) {
    let edit = sortedEdits[index];

    while (edit !== undefined && edit.endOffset <= token.startOffset) {
      index += 1;
      edit = sortedEdits[index];
    }

    if (edit !== undefined && edit.startOffset < token.endOffset) {
      return { isOverlapping: true, isSame: false };
    }

    if (isSame) {
      const other = repaired.next().value;
      isSame = other !== undefined && isSameData(token, other);
    }
  }

  return { isOverlapping: false, isSame: isSame && repaired.next().done === true };
};

const rejected = (
  reason: string,
  exactSourcePreserved: boolean,
): RepairVerificationResult => ({
  dataPreserved: false,
  exactSourcePreserved,
  reason,
  result: "rejected",
});

const isStrictJson = (input: string): boolean => {
  try {
    JSON.parse(input);
    return true;
  } catch {
    return false;
  }
};
