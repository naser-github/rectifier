import type { Diagnostic } from "./diagnostics";
import type { RepairAnalysisResult, RepairEligibility } from "./repair";
import type { ResultDocument } from "./result";

export type ValidationState = "idle" | "validating" | "validated" | "failed";
export type RepairState = "idle" | "analyzing" | "ready" | "accepted";
export type MobilePanel = "input" | "result" | "schema";
export type SchemaDraft = "draft-04" | "draft-07" | "2020-12";

/** What one check of the current input and schema found. */
export interface SchemaReport {
  /** "warning": passes, but the verdict may be wrong. "error": no verdict. */
  readonly status: "valid" | "warning" | "invalid" | "error";
  /** Null when the check ended before a draft was chosen. */
  readonly draft: SchemaDraft | null;
  readonly diagnostics: readonly Diagnostic[];
  readonly warnings: readonly string[];
}

export type SchemaStatus = "not-checked" | "checking" | SchemaReport["status"];

/** The durable part of the workspace: all that is saved in the browser. */
export interface StoredWorkspace {
  readonly input: string;
  readonly result: Pick<ResultDocument, "action" | "format" | "text"> | null;
  readonly schemaText: string;
  readonly isExample: boolean;
  readonly isCleared: boolean;
}

export interface WorkspaceState {
  readonly input: string;
  readonly revision: number;
  readonly inputSize: number | null;
  readonly sizeError: string | null;
  /** Why the last upload, of input or schema, was refused. */
  readonly uploadError: string | null;
  readonly isExample: boolean;
  /** The user emptied the input, so the sample must not come back. */
  readonly isCleared: boolean;
  /** Changes when the input document is replaced from outside the editor. */
  readonly inputGeneration: number;
  /** Changes when an action replaces the result document. */
  readonly resultGeneration: number;

  readonly validationState: ValidationState;
  readonly diagnostics: readonly Diagnostic[];
  /** More errors may appear once the certain ones are fixed. */
  readonly hasUncertainErrors: boolean;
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
  readonly schemaStatus: SchemaStatus;
  readonly schemaDiagnostics: readonly Diagnostic[];
  readonly schemaWarnings: readonly string[];
  readonly schemaDraft: SchemaDraft | null;

  readonly mobilePanel: MobilePanel;
}

export type WorkspaceAction =
  | { readonly type: "SET_INPUT"; readonly text: string; readonly isUpload: boolean }
  | { readonly type: "CLEAR_INPUT" }
  /** An edit that would pass the size limit; the document did not change. */
  | { readonly type: "REJECT_INPUT" }
  | { readonly type: "REJECT_UPLOAD"; readonly message: string }
  | { readonly type: "SET_VALIDATING" }
  /** The check ended without an answer. */
  | { readonly type: "SET_VALIDATION_FAILED"; readonly revision: number }
  | {
      readonly type: "SET_VALIDATION";
      readonly diagnostics: readonly Diagnostic[];
      readonly eligibility: RepairEligibility;
      readonly hasUncertainErrors: boolean;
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
  | { readonly type: "SET_SCHEMA_CHECKING" }
  /** Ignored unless a check is running. */
  | { readonly type: "SET_SCHEMA_REPORT"; readonly report: SchemaReport }
  | { readonly type: "SET_MOBILE_PANEL"; readonly panel: MobilePanel }
  | { readonly type: "SET_LOADED_STATE"; readonly state: WorkspaceState }
  | {
      readonly type: "SET_REPAIR_VALIDATION";
      readonly valid: boolean;
      readonly id: string;
    }
  | { readonly type: "SET_ANALYZING" }
  | { readonly type: "SET_REPAIR_ACCEPTED" }
  | { readonly type: "CLEAR_WORKSPACE" };

export const MAX_INPUT_SIZE = 10 * 1024 * 1024; // 10 MB

export const SIZE_ERROR_MESSAGE =
  "Input larger than 10 MB is not supported. Reduce the size and try again.";

export const VALIDATION_FAILED_MESSAGE =
  "JSON could not be checked. Edit or upload the input to try again.";

export const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  input: "",
  revision: 0,
  inputSize: null,
  sizeError: null,
  uploadError: null,
  isExample: false,
  isCleared: false,
  inputGeneration: 0,
  resultGeneration: 0,

  validationState: "idle",
  diagnostics: [],
  hasUncertainErrors: false,
  eligibility: null,

  result: null,
  lastValidJson: null,
  isResultInvalid: false,
  resultError: null,

  repairState: "idle",
  repairAnalysis: null,
  repairValidation: null,

  schemaText: "",
  schemaStatus: "not-checked",
  schemaDiagnostics: [],
  schemaWarnings: [],
  schemaDraft: null,

  mobilePanel: "input",
};
