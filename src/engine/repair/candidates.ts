import type { RepairCandidate } from "../../domain/repair";
import { applySyntaxEdits } from "./applyCandidate";
import { searchSyntaxRepairs } from "./rules";
import { tokenizeRepairInput } from "./tokenizer";
import { verifyRepairCandidate } from "./verifyCandidate";

export interface VerifiedRepairSearch {
  readonly candidates: readonly RepairCandidate[];
  /** How many meanings the input has, including any that failed verification. */
  readonly meanings: number | "too-many";
}

export const generateVerifiedRepairCandidates = (
  input: string,
): VerifiedRepairSearch => {
  const tokens = tokenizeRepairInput(input);
  const search = searchSyntaxRepairs(input, tokens);

  if (search.kind !== "found") {
    return { candidates: [], meanings: search.kind === "none" ? 0 : "too-many" };
  }

  const candidates: RepairCandidate[] = [];
  const seenRepairedText = new Set<string>();
  let meanings = 0;

  for (const draft of search.candidates) {
    const repairedText = applySyntaxEdits(input, draft.edits);

    if (seenRepairedText.has(repairedText)) {
      continue;
    }
    seenRepairedText.add(repairedText);
    meanings += 1;

    const verification = verifyRepairCandidate(
      input,
      repairedText,
      draft.edits,
      tokens,
    );

    if (verification.result !== "verified") {
      continue;
    }

    candidates.push({
      edits: draft.edits,
      id: `${draft.ruleId}-${String(meanings)}`,
      repairedText,
      summary: draft.summary,
      verification,
      ...(draft.warning !== undefined && { warning: draft.warning }),
    });
  }

  return { candidates, meanings };
};
