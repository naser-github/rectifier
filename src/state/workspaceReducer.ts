import {
  INITIAL_WORKSPACE_STATE,
  SIZE_ERROR_MESSAGE,
  type WorkspaceAction,
  type WorkspaceState,
} from "../domain/workspace";
import { exceedsSizeLimit } from "../lib/size";

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  switch (action.type) {
    case "SET_INPUT": {
      if (exceedsSizeLimit(action.text)) {
        return { ...state, sizeError: SIZE_ERROR_MESSAGE };
      }

      return {
        ...INITIAL_WORKSPACE_STATE,
        input: action.text,
        revision: state.revision + 1,
        inputSize: action.text.length,
        isExample: false,
        isCleared: action.text === "",
        inputGeneration: state.inputGeneration + (action.isUpload ? 1 : 0),
        resultGeneration: state.resultGeneration,
        schemaText: state.schemaText,
        mobilePanel: state.mobilePanel,
      };
    }

    case "CLEAR_INPUT": {
      return {
        ...INITIAL_WORKSPACE_STATE,
        // Never restart at 0: a late answer must not match a new document.
        revision: state.revision + 1,
        isCleared: true,
        inputGeneration: state.inputGeneration + 1,
        resultGeneration: state.resultGeneration,
        schemaText: state.schemaText,
        mobilePanel: state.mobilePanel,
      };
    }

    case "REJECT_INPUT": {
      return { ...state, sizeError: SIZE_ERROR_MESSAGE };
    }

    case "REJECT_UPLOAD": {
      return { ...state, uploadError: action.message };
    }

    case "SET_VALIDATION_FAILED": {
      if (action.revision !== state.revision) {
        return state;
      }
      return {
        ...state,
        validationState: "failed",
        diagnostics: [],
        hasUncertainErrors: false,
        eligibility: null,
      };
    }

    case "SET_VALIDATING": {
      return { ...state, validationState: "validating" };
    }

    case "SET_VALIDATION": {
      if (action.revision !== state.revision) {
        return state;
      }
      return {
        ...state,
        validationState: "validated",
        diagnostics: action.diagnostics,
        hasUncertainErrors: action.hasUncertainErrors,
        eligibility: action.eligibility,
      };
    }

    case "SET_RESULT": {
      const { result } = action;
      return {
        ...state,
        result,
        lastValidJson: result.format === "json" ? result.text : null,
        isResultInvalid: false,
        resultError: null,
        resultGeneration: state.resultGeneration + 1,
      };
    }

    // The editor already shows this text, so its undo history stays.
    case "SET_RESULT_TEXT": {
      const { result } = state;
      if (!result) return state;
      // A restored result has no recorded valid text before its first edit.
      const previousValid =
        result.format === "json" && !state.isResultInvalid ? result.text : null;
      return {
        ...state,
        result: { ...result, text: action.text },
        lastValidJson: state.lastValidJson ?? previousValid,
      };
    }

    case "SET_RESULT_CHECK": {
      // A check of text that is no longer on screen says nothing.
      if (state.result?.format !== "json" || state.result.text !== action.text) {
        return state;
      }
      return {
        ...state,
        lastValidJson: action.valid ? action.text : state.lastValidJson,
        isResultInvalid: !action.valid,
      };
    }

    case "CLEAR_RESULT": {
      return {
        ...state,
        result: null,
        lastValidJson: null,
        isResultInvalid: false,
        resultError: null,
      };
    }

    case "SET_RESULT_ERROR": {
      return { ...state, resultError: action.error };
    }

    case "CLEAR_RESULT_ERROR": {
      return { ...state, resultError: null };
    }

    case "SET_REPAIR_ANALYSIS": {
      if (action.revision !== state.revision) {
        return state;
      }
      return {
        ...state,
        repairState: "ready",
        repairAnalysis: action.analysis,
      };
    }

    case "CLEAR_REPAIR": {
      return {
        ...state,
        repairState: "idle",
        repairAnalysis: null,
        repairValidation: null,
      };
    }

    case "SET_ANALYZING": {
      return { ...state, repairState: "analyzing", repairAnalysis: null };
    }

    case "SET_REPAIR_ACCEPTED": {
      return { ...state, repairState: "accepted" };
    }

    case "SET_SCHEMA_TEXT": {
      return {
        ...state,
        schemaText: action.text,
        uploadError: null,
        schemaStatus: "not-checked",
        schemaDiagnostics: [],
        schemaWarnings: [],
        schemaDraft: null,
      };
    }

    case "SET_SCHEMA_CHECKING": {
      return {
        ...state,
        schemaStatus: "checking",
        schemaDiagnostics: [],
        schemaWarnings: [],
        schemaDraft: null,
      };
    }

    case "SET_SCHEMA_REPORT": {
      // An answer for an older schema or input finds no running check.
      if (state.schemaStatus !== "checking") return state;
      const { status, diagnostics, warnings, draft } = action.report;
      return {
        ...state,
        schemaStatus: status,
        schemaDiagnostics: diagnostics,
        schemaWarnings: warnings,
        schemaDraft: draft,
      };
    }

    case "SET_MOBILE_PANEL": {
      return { ...state, mobilePanel: action.panel };
    }

    case "SET_LOADED_STATE": {
      return {
        ...INITIAL_WORKSPACE_STATE,
        ...action.state,
        lastValidJson: null,
        // Loaded only before the first input edit, so there is no undo history to
        // leave behind. A new editor would drop the focus and lose a paste.
        inputGeneration: state.inputGeneration,
        resultGeneration: state.resultGeneration + 1,
      };
    }

    case "SET_REPAIR_VALIDATION": {
      return { ...state, repairValidation: { valid: action.valid, id: action.id } };
    }

    case "CLEAR_WORKSPACE": {
      return { ...INITIAL_WORKSPACE_STATE, isExample: false };
    }

    default: {
      return state;
    }
  }
}
