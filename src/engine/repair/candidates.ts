import type {
  RepairAssumption,
  RepairCandidate,
  RepairVerificationResult,
} from "../../domain/repair";
import { applySyntaxEdits } from "./applyCandidate";
import { isSameDocument } from "./fingerprint";
import { assumesOnlyOuterPair, searchLikelyRepairs } from "./likelySearch";
import { MAX_MEANINGS } from "./meanings";
import type { PlainWordRange } from "./plainPropertyWords";
import type { SyntaxRepairCandidate } from "./rules";
import { outlineRepair, searchSyntaxRepairs } from "./rules";
import { verifyRepairCandidate } from "./verifyCandidate";

export interface VerifiedRepairSearch {
  readonly candidates: readonly RepairCandidate[];
  /** How many meanings the input has, including any that failed verification. */
  readonly meanings: number | "too-many";
}

const NO_ASSUMPTIONS: readonly RepairAssumption[] = [];

/**
 * A strict plain-word reading gets its own verification. For other inputs the
 * safe search runs first, then the likely search checks for other meanings.
 */
export const generateVerifiedRepairCandidates = (
  input: string,
  plainWords?: readonly PlainWordRange[],
): VerifiedRepairSearch => {
  const candidates: RepairCandidate[] = [];
  const seenRepairedText = new Set<string>();
  let meanings = 0;

  const add = (
    ruleId: string,
    repairedText: string,
    { edits, summary, warning }: Omit<SyntaxRepairCandidate, "ruleId">,
    assumptions: readonly RepairAssumption[],
  ): void => {
    seenRepairedText.add(repairedText);
    meanings += 1;

    const verification: RepairVerificationResult = verifyRepairCandidate(
      input,
      repairedText,
      edits,
      assumptions,
    );
    if (verification.result !== "verified") return;

    candidates.push({
      assumptions,
      edits,
      id: `${ruleId}-${String(meanings)}`,
      repairedText,
      summary,
      verification,
      ...(warning !== undefined && { warning }),
    });
  };

  // The strict word scan proved that quoting the words is the only fix needed.
  if (plainWords !== undefined) {
    const kind = "plain-property-word";
    const assumptions = plainWords.map(
      (range): RepairAssumption => ({ ...range, kind }),
    );
    const kinds = [kind] as const;
    const edits = plainWords.map(({ startOffset, endOffset }) => ({
      endOffset,
      kinds,
      replacement: `"${input.slice(startOffset, endOffset)}"`,
      startOffset,
      type: "replace" as const,
    }));
    add(kind, applySyntaxEdits(input, edits), { edits, summary: "" }, assumptions);
    return { candidates: candidates.map(describeAlone), meanings };
  }

  const search = searchSyntaxRepairs(input);
  if (search.kind === "too-many") return { candidates: [], meanings: "too-many" };

  for (const draft of search.kind === "found" ? search.candidates : []) {
    const repairedText = applySyntaxEdits(input, draft.edits);
    if (seenRepairedText.has(repairedText)) continue;
    add(draft.ruleId, repairedText, draft, NO_ASSUMPTIONS);
  }

  const likely = searchLikelyRepairs(input);
  // A meaning that cannot be offered would be missing among the choices.
  const isBlocked =
    likely.includes(null) ||
    (likely.length > 0 &&
      search.kind === "none" &&
      !likely.some((draft) => draft && assumesOnlyOuterPair(draft.assumptions)) &&
      outlineRepair(input) !== null);
  if (isBlocked) return { candidates: [], meanings: meanings + likely.length };

  for (const draft of likely) {
    if (draft === null) continue;
    const repairedText = applySyntaxEdits(input, draft.edits);
    const isKnown =
      seenRepairedText.has(repairedText) ||
      candidates.some((known) => isSameDocument(known.repairedText, repairedText));
    if (!isKnown) add("likely", repairedText, draft, draft.assumptions);
  }

  if (meanings > MAX_MEANINGS) return { candidates: [], meanings };
  // The label of a reading only tells choices apart.
  return {
    candidates: meanings === 1 ? candidates.map(describeAlone) : candidates,
    meanings,
  };
};

const describeAlone = (candidate: RepairCandidate): RepairCandidate => {
  const { length } = candidate.assumptions;
  return length === 0
    ? candidate
    : {
        ...candidate,
        summary:
          length === 1
            ? "This repair is right only if one assumption is right."
            : `This repair is right only if all ${length.toLocaleString("en-US")} assumptions are right.`,
      };
};
