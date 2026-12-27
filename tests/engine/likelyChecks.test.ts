import { describe, expect, it } from "vitest";

import type { RepairAssumptionKind } from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { ASSUMPTION_CHECKS } from "../../src/engine/repair/assumptionChecks";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";
import { assume, change } from "../fixtures/madeUpLikelyRules";
import { brokenJsonCases } from "../fixtures/broken-json-cases";

// An object, so that a new kind cannot be forgotten here.
const KINDS = Object.keys({
  comment: true,
  "documents-to-array": true,
  "line-break-in-text": true,
  "missing-line-quote": true,
  "missing-name-quote": true,
  "missing-outer-braces": true,
  "python-word": true,
} satisfies Record<RepairAssumptionKind, true>) as readonly RepairAssumptionKind[];

describe("the real assumption checks", () => {
  it.each(KINDS.filter((kind) => ASSUMPTION_CHECKS[kind] === undefined))(
    "reject %s, which has no check yet",
    (kind) => {
      const edits = [change(1, 5, "true", kind)];
      expect(
        verifyRepairCandidate("[True]", applySyntaxEdits("[True]", edits), edits, [
          assume(kind, 1, 5),
        ]).result,
      ).toBe("rejected");
    },
  );

  it("give no assumption to a safe repair", () => {
    for (const { input, outcome } of brokenJsonCases) {
      if (outcome !== "safe") continue;
      const analysis = analyzeJsonRepair(input);
      expect(analysis.kind === "safe" && analysis.candidate.assumptions).toEqual([]);
    }
  });
});
