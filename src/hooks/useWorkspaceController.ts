import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  INITIAL_WORKSPACE_STATE,
  type WorkspaceAction,
  type WorkspaceState,
} from "../domain/workspace";
import type { ResultDocument } from "../domain/result";
import type { TreeRow } from "../domain/tree";
import { workspaceReducer } from "../state/workspaceReducer";
import type { WorkerClient } from "./useWorkerClient";
import type { LoadResult } from "./useWorkspacePersistence";
import { useWorkspacePersistence } from "./useWorkspacePersistence";
import { checkPasteSize } from "../lib/files";

const DEBOUNCE_MS = 300;

/** View rows together with the result text they were built from. */
export interface ResultTree {
  readonly text: string;
  readonly rows: readonly TreeRow[] | null;
}

export interface WorkspaceController {
  readonly state: WorkspaceState;
  readonly tree: ResultTree | null;
  readonly requestTree: (text: string) => void;
  readonly dispatch: React.Dispatch<WorkspaceAction>;
  readonly handleInputChange: (text: string) => void;
  readonly handleUpload: (text: string) => void;
  readonly handleResultEdit: (result: ResultDocument) => void;
  readonly handleClear: () => void;
  readonly clearSaved: () => Promise<void>;
  readonly loadResult: LoadResult | null;
  readonly loadError: boolean;
}

/**
 * Orchestrates the workspace reducer, worker validation, and persistence.
 *
 * - Manages input changes (debounced typing, immediate upload).
 * - Connects worker validation responses to the reducer.
 * - Persists the latest workspace after an idle delay.
 * - Restores a saved workspace or loads the first-visit sample on mount.
 */
export function useWorkspaceController(client: WorkerClient): WorkspaceController {
  const [state, dispatch] = useReducer(workspaceReducer, INITIAL_WORKSPACE_STATE);
  const { loadResult, loadError, clearSaved, markEdited, save } =
    useWorkspacePersistence();

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);
  const pendingEditedResultValidationIdRef = useRef<string | null>(null);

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

    if (loadResult.kind === "saved") {
      dispatch({ type: "SET_LOADED_STATE", state: loadResult.state });
    } else {
      // First visit — load sample with isExample: true
      dispatch({
        type: "SET_INPUT",
        text: loadResult.state.input,
        isUpload: true,
      });
      // Mark the input as the example
      dispatch({ type: "SET_EXAMPLE" });
    }
  }, [loadResult]);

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
            type: "SET_SCHEMA_DIAGNOSTICS",
            diagnostics: response.diagnostics,
          });
          break;
        case "failed":
          // A failed repair analysis must not stay "analyzing".
          dispatch({ type: "CLEAR_REPAIR" });
          dispatch({ type: "SET_RESULT_ERROR", error: response.message });
          break;
      }
    });
  }, [client]);

  // -----------------------------------------------------------------------
  // Send input to the worker for validation
  // -----------------------------------------------------------------------
  const sendToWorker = useCallback(
    (text: string): void => {
      // Dispatch SET_VALIDATING so UI can show "Checking…"
      dispatch({ type: "SET_VALIDATING" });
      client.setSource({ revision: state.revision + 1, text });
    },
    [client, state.revision],
  );

  // -----------------------------------------------------------------------
  // Handle typed/pasted input (debounced)
  // -----------------------------------------------------------------------
  const handleInputChange = useCallback(
    (text: string): void => {
      // Cancel pending debounce
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      // Running jobs belong to the old input; drop them before the debounce wait
      client.invalidate();
      markEdited();

      // Reject oversized input
      const limitMessage = checkPasteSize(text);
      if (limitMessage !== null) {
        dispatch({
          type: "SET_INPUT",
          text,
          isUpload: false,
        });
        return;
      }

      // Update the input immediately (clears dependent state)
      dispatch({ type: "SET_INPUT", text, isUpload: false });

      // Debounce validation
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        sendToWorker(text);
      }, DEBOUNCE_MS);
    },
    [client, markEdited, sendToWorker],
  );

  // -----------------------------------------------------------------------
  // Handle file upload (immediate)
  // -----------------------------------------------------------------------
  const handleUpload = useCallback(
    (text: string): void => {
      // Cancel pending debounce
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      client.invalidate();
      markEdited();
      dispatch({ type: "SET_INPUT", text, isUpload: true });
      sendToWorker(text);
    },
    [client, markEdited, sendToWorker],
  );

  // -----------------------------------------------------------------------
  // Handle clear
  // -----------------------------------------------------------------------
  const handleClear = useCallback((): void => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    client.invalidate();
    markEdited();
    dispatch({ type: "CLEAR_INPUT" });
  }, [client, markEdited]);

  const handleResultEdit = useCallback(
    (result: ResultDocument): void => {
      markEdited();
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

  // -----------------------------------------------------------------------
  // Cleanup debounce on unmount
  // -----------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return {
    state,
    tree,
    requestTree,
    dispatch,
    handleInputChange,
    handleUpload,
    handleResultEdit,
    handleClear,
    clearSaved,
    loadResult,
    loadError,
  };
}
