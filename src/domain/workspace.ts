import type { Diagnostic } from "./diagnostics";
import type { RepairAnalysisResult, RepairEligibility } from "./repair";
import type { ResultDocument } from "./result";

export type ValidationState = "idle" | "validating" | "validated";
export type RepairState = "idle" | "analyzing" | "ready" | "accepted";
export type MobilePanel = "input" | "result" | "schema";

export interface WorkspaceState {
  readonly input: string;
  readonly revision: number;
  readonly inputSize: number | null;
  readonly sizeError: string | null;
  readonly isExample: boolean;
  /** The user emptied the input, so the sample must not come back. */
  readonly isCleared: boolean;
  /** Changes when the input document is replaced from outside the editor. */
  readonly inputGeneration: number;
  /** Changes when an action replaces the result document. */
  readonly resultGeneration: number;

  readonly validationState: ValidationState;
  readonly diagnostics: readonly Diagnostic[];
  readonly eligibility: RepairEligibility | null;

  /** `result.text` is exactly what the editor shows, also when it is invalid. */
  readonly result: ResultDocument | null;
  /** The newest JSON result text that passed validation. Never saved. */
  readonly lastValidJson: string | null;
  /** The edited JSON result failed its check. */
  readonly isResultInvalid: boolean;
  readonly resultError: string | null;

  readonly repairState: RepairState;
  readonly repairAnalysis: RepairAnalysisResult | null;
  readonly repairValidation: { readonly valid: boolean; readonly id: string } | null;

  readonly schemaText: string;
  readonly schemaDiagnostics: readonly Diagnostic[];

  readonly mobilePanel: MobilePanel;
}

export type WorkspaceAction =
  | { readonly type: "SET_INPUT"; readonly text: string; readonly isUpload: boolean }
  | { readonly type: "CLEAR_INPUT" }
  | { readonly type: "SET_VALIDATING" }
  | {
      readonly type: "SET_VALIDATION";
      readonly diagnostics: readonly Diagnostic[];
      readonly eligibility: RepairEligibility;
      readonly revision: number;
    }
  | { readonly type: "SET_RESULT"; readonly result: ResultDocument }
  | { readonly type: "SET_RESULT_TEXT"; readonly text: string }
  | {
      readonly type: "SET_RESULT_CHECK";
      readonly text: string;
      readonly valid: boolean;
    }
  | { readonly type: "CLEAR_RESULT" }
  | { readonly type: "SET_RESULT_ERROR"; readonly error: string }
  | { readonly type: "CLEAR_RESULT_ERROR" }
  | {
      readonly type: "SET_REPAIR_ANALYSIS";
      readonly analysis: RepairAnalysisResult;
      readonly revision: number;
    }
  | { readonly type: "CLEAR_REPAIR" }
  | { readonly type: "SET_SCHEMA_TEXT"; readonly text: string }
  | {
      readonly type: "SET_SCHEMA_DIAGNOSTICS";
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly type: "SET_MOBILE_PANEL"; readonly panel: MobilePanel }
  | { readonly type: "SET_LOADED_STATE"; readonly state: WorkspaceState }
  | { readonly type: "SET_EXAMPLE" }
  | {
      readonly type: "SET_REPAIR_VALIDATION";
      readonly valid: boolean;
      readonly id: string;
    }
  | { readonly type: "SET_ANALYZING" }
  | { readonly type: "SET_REPAIR_ACCEPTED" }
  | { readonly type: "CLEAR_WORKSPACE" };

export const MAX_INPUT_SIZE = 10 * 1024 * 1024; // 10 MB

export const SIZE_ERROR_MESSAGE = "File exceeds 10 MB limit.";

export const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  input: "",
  revision: 0,
  inputSize: null,
  sizeError: null,
  isExample: false,
  isCleared: false,
  inputGeneration: 0,
  resultGeneration: 0,

  validationState: "idle",
  diagnostics: [],
  eligibility: null,

  result: null,
  lastValidJson: null,
  isResultInvalid: false,
  resultError: null,

  repairState: "idle",
  repairAnalysis: null,
  repairValidation: null,

  schemaText: "",
  schemaDiagnostics: [],

  mobilePanel: "input",
};
