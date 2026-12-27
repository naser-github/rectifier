import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  INITIAL_WORKSPACE_STATE,
  type WorkspaceAction,
  type WorkspaceState,
} from "../domain/workspace";
import type { ResultDocument } from "../domain/result";
import type { TreeRow } from "../domain/tree";
import type { WorkerResponse } from "../domain/workerProtocol";
import { workspaceReducer } from "../state/workspaceReducer";
import type { WorkerClient } from "./useWorkerClient";
import type { LoadResult } from "./useWorkspacePersistence";
import { useWorkspacePersistence } from "./useWorkspacePersistence";
import { readJsonFile } from "../lib/files";
import { exceedsSizeLimit } from "../lib/size";

const DEBOUNCE_MS = 300;

type FailedResponse = Extract<WorkerResponse, { kind: "failed" }>;

/** View rows together with the result text they were built from. */
export interface ResultTree {
  readonly text: string;
  readonly rows: readonly TreeRow[] | null;
  /** Why the rows could not be built. */
  readonly error?: string;
}

export interface WorkspaceController {
  readonly state: WorkspaceState;
  readonly tree: ResultTree | null;
  readonly requestTree: (text: string) => void;
  readonly dispatch: React.Dispatch<WorkspaceAction>;
  readonly handleInputChange: (text: string) => void;
  readonly handleInputRejected: () => void;
  readonly handleFileUpload: (file: File) => void;
  readonly handleSchemaChange: (text: string) => void;
  readonly handleSchemaUpload: (file: File) => void;
  readonly handleResultEdit: (result: ResultDocument) => void;
  readonly handleClear: () => void;
  readonly clearSaved: () => Promise<void>;
  readonly loadResult: LoadResult | null;
  readonly loadError: boolean;
}

/**
 * Orchestrates the workspace reducer, worker validation, and persistence.
 *
 * - Manages input changes (debounced typing, immediate upload and restore).
 * - Connects worker validation responses to the reducer.
 * - Persists the latest workspace after an idle delay.
 * - Restores a saved workspace or loads the first-visit sample on mount.
 */
export function useWorkspaceController(client: WorkerClient): WorkspaceController {
  const [state, dispatch] = useReducer(workspaceReducer, INITIAL_WORKSPACE_STATE);
  const { loadResult, loadError, clearSaved, markEdited, save } =
    useWorkspacePersistence();

  const loadedRef = useRef(false);
  // Typed input waits for a pause; other new documents are checked at once.
  const isTypedRef = useRef(false);
  // A newer action on a document makes an earlier file read obsolete.
  const inputReadRef = useRef(0);
  const schemaReadRef = useRef(0);
  // What the user changed before the saved workspace arrived must stay.
  const hasInputEditRef = useRef(false);
  const schemaEditRef = useRef<string | null>(null);
  const pendingEditedResultValidationIdRef = useRef<string | null>(null);
  const hasEditCheckFailedRef = useRef(false);

  const [tree, setTree] = useState<ResultTree | null>(null);
  const pendingTreeRef = useRef<{ readonly id: string; readonly text: string } | null>(
    null,
  );

  // -----------------------------------------------------------------------
  // Apply persisted state when load completes
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (!loadResult || loadedRef.current) return;
    loadedRef.current = true;

    const loaded = loadResult.state;
    const editedSchema = schemaEditRef.current;
    if (hasInputEditRef.current) {
      if (editedSchema === null) {
        dispatch({ type: "SET_SCHEMA_TEXT", text: loaded.schemaText });
      }
      return;
    }

    isTypedRef.current = false;
    dispatch({
      type: "SET_LOADED_STATE",
      state: { ...loaded, schemaText: editedSchema ?? loaded.schemaText },
    });
    // Whether an edited result was invalid is not saved, so check it again
    if (loaded.result?.format === "json") {
      pendingEditedResultValidationIdRef.current = client.validateResult(loaded.result);
    }
  }, [loadResult, client]);

  // -----------------------------------------------------------------------
  // End the job that the worker could not finish
  // -----------------------------------------------------------------------
  const handleFailure = useCallback((response: FailedResponse): void => {
    const { id, job, message } = response;
    if (job === "source") {
      dispatch({ type: "SET_VALIDATION_FAILED", revision: response.revision ?? -1 });
      return;
    }
    if (job === "tree") {
      const pending = pendingTreeRef.current;
      if (id === pending?.id) {
        setTree({ text: pending.text, rows: null, error: message });
      }
      return;
    }
    if (job === "analysis" || job === "repair-check") {
      dispatch({ type: "CLEAR_REPAIR" });
    }
    if (job === "schema") {
      dispatch({
        type: "SET_SCHEMA_REPORT",
        report: {
          status: "error",
          draft: null,
          diagnostics: [
            {
              code: "schema.failed",
              message,
              position: { offset: 0, line: 1, column: 1 },
              reliability: "confirmed",
              repairState: "not-applicable",
              severity: "error",
            },
          ],
          warnings: [],
        },
      });
      return;
    }
    if (job === "edit-check") hasEditCheckFailedRef.current = true;
    dispatch({ type: "SET_RESULT_ERROR", error: message });
  }, []);

  // -----------------------------------------------------------------------
  // Wire worker responses to the reducer
  // -----------------------------------------------------------------------
  useEffect(() => {
    client.setResponseHandler((response) => {
      switch (response.kind) {
        case "source-validated":
          dispatch({
            type: "SET_VALIDATION",
            diagnostics: response.diagnostics,
            eligibility: response.eligibility,
            hasUncertainErrors: response.hasUncertainErrors,
            revision: response.revision,
          });
          break;
        case "repair-analysis-complete":
          dispatch({
            type: "SET_REPAIR_ANALYSIS",
            analysis: response.analysis,
            revision: response.revision,
          });
          break;
        case "result-validation-complete":
          if (response.id === pendingEditedResultValidationIdRef.current) {
            pendingEditedResultValidationIdRef.current = null;
            dispatch({
              type: "SET_RESULT_CHECK",
              text: response.result.text,
              valid: response.valid,
            });
          } else {
            dispatch({
              type: "SET_REPAIR_VALIDATION",
              valid: response.valid,
              id: response.id,
            });
          }
          break;
        case "tree-rows-complete":
          if (response.id === pendingTreeRef.current?.id) {
            setTree({ text: pendingTreeRef.current.text, rows: response.rows });
          }
          break;
        case "format-complete":
          // A new result gets a new try at a view that failed
          setTree((built) => (built?.error === undefined ? built : null));
          dispatch({
            type: "SET_RESULT",
            result: response.result,
          });
          break;
        case "conversion-complete":
          dispatch({
            type: "SET_RESULT",
            result: response.result,
          });
          break;
        case "schema-validation-complete":
          dispatch({
            type: "SET_SCHEMA_REPORT",
            report: response.report,
          });
          break;
        case "failed":
          handleFailure(response);
          break;
      }
    });
  }, [client, handleFailure]);

  // -----------------------------------------------------------------------
  // Send each new input document to the worker for validation
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (state.input === "") return;

    const send = (): void => {
      // Dispatch SET_VALIDATING so UI can show "Checking…"
      dispatch({ type: "SET_VALIDATING" });
      client.setSource({ revision: state.revision, text: state.input });
    };
    if (!isTypedRef.current) {
      send();
      return;
    }
    const timer = setTimeout(send, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [client, state.revision, state.input]);

  /** Running jobs belong to the old input, and so does a running file read. */
  const startInputEdit = useCallback((): void => {
    inputReadRef.current += 1;
    hasInputEditRef.current = true;
    client.invalidate();
    markEdited();
  }, [client, markEdited]);

  const handleInputRejected = useCallback((): void => {
    dispatch({ type: "REJECT_INPUT" });
  }, []);

  // -----------------------------------------------------------------------
  // Handle typed/pasted input (debounced)
  // -----------------------------------------------------------------------
  const handleInputChange = useCallback(
    (text: string): void => {
      if (exceedsSizeLimit(text)) {
        handleInputRejected();
        return;
      }
      startInputEdit();
      isTypedRef.current = true;
      // Update the input immediately (clears dependent state)
      dispatch({ type: "SET_INPUT", text, isUpload: false });
    },
    [handleInputRejected, startInputEdit],
  );

  // -----------------------------------------------------------------------
  // Handle file upload (immediate)
  // -----------------------------------------------------------------------
  const handleFileUpload = useCallback(
    (file: File): void => {
      const read = ++inputReadRef.current;
      void readJsonFile(file).then((result) => {
        if (read !== inputReadRef.current) return;
        if (result.kind === "rejected") {
          dispatch({ type: "REJECT_UPLOAD", message: result.message });
          return;
        }
        startInputEdit();
        isTypedRef.current = false;
        dispatch({ type: "SET_INPUT", text: result.text, isUpload: true });
      });
    },
    [startInputEdit],
  );

  // -----------------------------------------------------------------------
  // Handle clear
  // -----------------------------------------------------------------------
  const handleClear = useCallback((): void => {
    startInputEdit();
    dispatch({ type: "CLEAR_INPUT" });
  }, [startInputEdit]);

  // -----------------------------------------------------------------------
  // Schema text
  // -----------------------------------------------------------------------
  const handleSchemaChange = useCallback(
    (text: string): void => {
      schemaReadRef.current += 1;
      schemaEditRef.current = text;
      markEdited();
      dispatch({ type: "SET_SCHEMA_TEXT", text });
    },
    [markEdited],
  );

  const handleSchemaUpload = useCallback(
    (file: File): void => {
      const read = ++schemaReadRef.current;
      void readJsonFile(file).then((result) => {
        if (read !== schemaReadRef.current) return;
        if (result.kind === "rejected") {
          dispatch({ type: "REJECT_UPLOAD", message: result.message });
          return;
        }
        handleSchemaChange(result.text);
      });
    },
    [handleSchemaChange],
  );

  const handleResultEdit = useCallback(
    (result: ResultDocument): void => {
      markEdited();
      if (hasEditCheckFailedRef.current) {
        hasEditCheckFailedRef.current = false;
        dispatch({ type: "CLEAR_RESULT_ERROR" });
      }
      dispatch({ type: "SET_RESULT_TEXT", text: result.text });
      if (result.format === "json") {
        pendingEditedResultValidationIdRef.current = client.validateResult(result);
      }
    },
    [client, markEdited],
  );

  const requestTree = useCallback(
    (text: string): void => {
      pendingTreeRef.current = { id: client.buildTree(text), text };
    },
    [client],
  );

  // -----------------------------------------------------------------------
  // Save state on changes (debounced via persistence hook)
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (state.revision > 0) {
      save(state);
    }
  }, [state, save]);

  return {
    state,
    tree,
    requestTree,
    dispatch,
    handleInputChange,
    handleInputRejected,
    handleFileUpload,
    handleSchemaChange,
    handleSchemaUpload,
    handleResultEdit,
    handleClear,
    clearSaved,
    loadResult,
    loadError,
  };
}
