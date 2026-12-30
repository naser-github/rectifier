import { VALIDATION_FAILED_MESSAGE, type WorkspaceState } from "../domain/workspace";

export type ActionId =
  | "beautify"
  | "minify"
  | "convert"
  | "convert-csv"
  | "repair-json"
  | "schema-check";

export interface ActionEligibility {
  readonly enabled: boolean;
  readonly reason: string;
}

/**
 * Returns whether an action is enabled and, when disabled, why.
 *
 * The reason is a short human-readable string like
 * "Paste JSON first." or "Requires valid JSON. Fix the syntax error first."
 * that a DisabledReason tooltip can surface.
 */
export function getActionEligibility(
  state: WorkspaceState,
  action: ActionId,
): ActionEligibility {
  switch (action) {
    case "beautify":
    case "minify":
    case "convert":
      return getFormatConversionEligibility(state);

    case "convert-csv":
      return getCsvEligibility(state);

    case "repair-json":
      return getRepairJsonEligibility(state);

    case "schema-check":
      return getSchemaCheckEligibility(state);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getFormatConversionEligibility(state: WorkspaceState): ActionEligibility {
  if (!state.input) {
    return { enabled: false, reason: "Paste JSON first." };
  }

  if (state.validationState === "failed") {
    return { enabled: false, reason: VALIDATION_FAILED_MESSAGE };
  }

  if (state.validationState !== "validated") {
    return { enabled: false, reason: "Waiting for validation…" };
  }

  if (state.diagnostics.length > 0) {
    return {
      enabled: false,
      reason: "Requires valid JSON. Fix the syntax error first.",
    };
  }

  return { enabled: true, reason: "" };
}

/**
 * Looks only at how the valid JSON starts, so nothing is parsed here. A list that
 * mixes objects with other values is still refused by the conversion itself.
 */
function getCsvEligibility(state: WorkspaceState): ActionEligibility {
  const base = getFormatConversionEligibility(state);
  if (!base.enabled) return base;

  return /^\s*(\{|\[\s*\{)/.test(state.input)
    ? base
    : { enabled: false, reason: "CSV needs an object or a list of objects." };
}

/** The one line under "Actions" that says where the document stands. */
export function getStateLabel(state: WorkspaceState, isRepaired: boolean): string {
  if (!state.input) return "Waiting for input";
  if (state.validationState === "failed") return "Stopped";
  if (state.validationState !== "validated") return "Checking\u2026";
  if (state.diagnostics.length === 0) return "Ready";
  if (isRepaired) return "Repaired";
  return state.eligibility?.isEligible ? "Repair available" : "Fix by hand";
}

function getRepairJsonEligibility(state: WorkspaceState): ActionEligibility {
  if (!state.input) {
    return {
      enabled: false,
      reason: "Paste JSON first.",
    };
  }

  if (state.validationState === "failed") {
    return { enabled: false, reason: VALIDATION_FAILED_MESSAGE };
  }

  if (state.validationState !== "validated") {
    return {
      enabled: false,
      reason: "Waiting for validation…",
    };
  }

  if (state.diagnostics.length === 0) {
    return {
      enabled: false,
      reason: "JSON is valid. No repair needed.",
    };
  }

  if (!state.eligibility?.isEligible) {
    return {
      enabled: false,
      reason: "No safe repair can be proposed. Edit the JSON manually.",
    };
  }

  return { enabled: true, reason: "" };
}

function getSchemaCheckEligibility(state: WorkspaceState): ActionEligibility {
  if (!state.input) {
    return { enabled: false, reason: "Paste JSON first." };
  }

  if (state.validationState === "failed") {
    return { enabled: false, reason: VALIDATION_FAILED_MESSAGE };
  }

  if (state.validationState !== "validated") {
    return {
      enabled: false,
      reason: "Waiting for validation…",
    };
  }

  if (state.diagnostics.length > 0) {
    return {
      enabled: false,
      reason: "Requires valid JSON. Fix the syntax error first.",
    };
  }

  return { enabled: true, reason: "" };
}
