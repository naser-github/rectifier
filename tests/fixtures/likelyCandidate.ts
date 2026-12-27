import type { RepairAssumption, RepairCandidate } from "../../src/domain/repair";
import type { SyntaxEdit } from "../../src/domain/repair";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";

/** A made-up candidate, as the engine gives it. */
export const likelyCandidate = (
  input: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
  overrides: Partial<RepairCandidate> = {},
): RepairCandidate => ({
  assumptions,
  edits,
  id: "likely-1",
  repairedText: applySyntaxEdits(input, edits),
  summary: "This repair is right only if all assumptions are right.",
  verification: {
    dataPreserved: false,
    preservation: "with-assumptions",
    result: "verified",
  },
  ...overrides,
});
