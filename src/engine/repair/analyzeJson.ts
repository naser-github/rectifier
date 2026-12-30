import type { RepairAnalysisResult, RepairEligibility } from "../../domain/repair";
import { isStrictJson } from "../json/strictJson";
import { generateVerifiedRepairCandidates } from "./candidates";
import { findRepairLimitBreach, MAX_REPAIR_CHANGES } from "./limits";
import { findPlainPropertyWords } from "./plainPropertyWords";
import type { RepairOutlook } from "./repairOutlook";
import { createRepairOutlook } from "./repairOutlook";
import { canReadAsItIs } from "./rules";

export interface RepairEligibilityInput {
  readonly diagnosticCode: string;
  readonly input: string;
  /** Of the same input, when it is known already. */
  readonly outlook?: RepairOutlook;
}

// Codes that name a rule. Others can still be repairable, e.g. "[1 2]".
const RULE_CODES = new Set([
  "json.missing-closing-delimiter",
  "json.missing-colon",
  "json.missing-comma",
  "json.single-quote-delimiters",
  "json.trailing-comma",
]);

const OVER_LIMIT: RepairAnalysisResult = {
  guidance:
    "This input has too many errors, or is nested too deeply, for Repair JSON. Edit the JSON manually.",
  kind: "manual",
  reason: "unsupported-syntax",
};

export const analyzeJsonRepair = (input: string): RepairAnalysisResult => {
  if (isStrictJson(input)) {
    return {
      guidance: "This input is already valid JSON, so Repair JSON is not needed.",
      kind: "manual",
      reason: "valid-json",
    };
  }

  const words = findPlainPropertyWords(input, MAX_REPAIR_CHANGES);
  if (words?.kind === "over-limit") return OVER_LIMIT;

  // One text without its closing quote turns all that follows inside out, and then the
  // input seems to have a million errors. A likely repair may still take it, and that
  // search has its own limit. When the input can be read as it is, the errors are real.
  const isOverLimit = words === null && findRepairLimitBreach(input) !== null;
  if (isOverLimit && canReadAsItIs(input)) return OVER_LIMIT;

  const { candidates, meanings } = generateVerifiedRepairCandidates(
    input,
    words?.words,
  );
  const [first] = candidates;

  if (meanings === 1 && first !== undefined) {
    return { candidate: first, kind: first.assumptions.length > 0 ? "likely" : "safe" };
  }

  // One verified choice out of several meanings is still not offered as safe.
  if (candidates.length > 1) {
    return {
      choices: candidates,
      kind: "ambiguous",
      manualGuidance: candidates.some(({ assumptions }) => assumptions.length > 0)
        ? "More than one repair is possible, and not every one is certain to preserve the same data. Choose the intended meaning or edit manually."
        : "More than one syntax-only repair preserves the same data tokens. Choose the intended structure or edit manually.",
    };
  }

  if (isOverLimit) return OVER_LIMIT;

  return {
    guidance:
      meanings === "too-many"
        ? "A closing bracket or brace is missing and could belong in many places. Edit the JSON manually."
        : "Rectifier cannot prove a safe syntax-only repair for this input. Edit the JSON manually.",
    kind: "manual",
    reason: "unverified",
  };
};

/**
 * Says whether the document may be repairable. The whole document decides; the
 * diagnostic code only picks the refusal reason.
 */
export const classifyRepairEligibility = ({
  diagnosticCode,
  input,
  outlook = createRepairOutlook(input),
}: RepairEligibilityInput): RepairEligibility => {
  if (isStrictJson(input)) {
    return { diagnosticCode, isEligible: false, reason: "valid-json" };
  }

  const verdict = outlook.verdict();
  if (verdict.kind === "blocked" || verdict.kind === "none") {
    return {
      diagnosticCode,
      isEligible: false,
      reason: RULE_CODES.has(diagnosticCode)
        ? "ambiguous-syntax"
        : "unsupported-diagnostic",
    };
  }

  return { diagnosticCode, isEligible: true, ruleId: verdict.ruleId };
};
