import type { RepairVerificationResult, SyntaxEdit } from "../../domain/repair";
import { applySyntaxEdits } from "./applyCandidate";
import {
  createDataFingerprint,
  createTokenFingerprint,
  fingerprintsEqual,
} from "./fingerprint";
import type { RepairToken } from "./tokenizer";
import { tokenizeRepairInput } from "./tokenizer";

export const verifyRepairCandidate = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
  /** The caller's tokens of the original, so that it is read only once. */
  tokens?: readonly RepairToken[],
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

  const originalTokens = tokens ?? tokenizeRepairInput(originalText);

  if (overlapsProtectedData(originalTokens, edits)) {
    return rejected("syntax-edit-overlaps-protected-data", true);
  }

  if (
    !fingerprintsEqual(
      createTokenFingerprint(originalTokens),
      createDataFingerprint(repairedText),
    )
  ) {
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

// Tokens and sorted edits both run left to right, so one pass is enough.
const overlapsProtectedData = (
  tokens: readonly RepairToken[],
  edits: readonly SyntaxEdit[],
): boolean => {
  const sortedEdits = [...edits].sort(byStartOffset);
  let index = 0;

  return tokens.some((token) => {
    if (token.kind === "syntax") {
      return false;
    }

    let edit = sortedEdits[index];

    while (edit !== undefined && edit.endOffset <= token.startOffset) {
      index += 1;
      edit = sortedEdits[index];
    }

    return edit !== undefined && edit.startOffset < token.endOffset;
  });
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
