import { get, set, del } from "idb-keyval";
import { useCallback, useEffect, useRef, useState } from "react";
import { INITIAL_WORKSPACE_STATE, type WorkspaceState } from "../domain/workspace";
import { SAMPLE_JSON } from "../lib/sampleJson";
import { getEncodedByteSize } from "../lib/size";

const STORAGE_KEY = "rectifier-workspace";
// A reload can abort a database write that has just started. localStorage is
// written synchronously, so Clear is also noted there until the write is done.
const CLEARED_MARKER_KEY = "rectifier-cleared";

const IDLE_SAVE_DELAY_MS = 1_500;
const MAX_PERSISTED_INPUT_BYTES = 1024 * 1024;

const setClearedMarker = (isSet: boolean): void => {
  try {
    if (isSet) localStorage.setItem(CLEARED_MARKER_KEY, "1");
    else localStorage.removeItem(CLEARED_MARKER_KEY);
  } catch {
    // Storage failure must never break core behaviour
  }
};

const hasClearedMarker = (): boolean => {
  try {
    return localStorage.getItem(CLEARED_MARKER_KEY) !== null;
  } catch {
    return false;
  }
};

/** A Clear that did not reach the database wins over the older saved record. */
const clearedResult = (saved: WorkspaceState | undefined): LoadResult => ({
  kind: "saved",
  state: {
    ...INITIAL_WORKSPACE_STATE,
    isCleared: true,
    revision: (saved?.revision ?? 0) + 1,
    schemaText: saved?.schemaText ?? "",
  },
});

export type LoadResult =
  | {
      readonly kind: "saved";
      readonly state: WorkspaceState;
    }
  | {
      readonly isExample: true;
      readonly kind: "first-visit";
      readonly state: WorkspaceState;
    };

export interface PersistenceAPI {
  readonly loadResult: LoadResult | null;
  readonly loadError: boolean;
  readonly clearSaved: () => Promise<void>;
  /** Call on a real user edit; saving stays off after `clearSaved` until then. */
  readonly markEdited: () => void;
  readonly save: (state: WorkspaceState) => void;
}

/**
 * Loads the saved workspace on mount and provides debounced save and clear.
 *
 * - On mount, checks IndexedDB for a saved workspace.
 * - If found, restores it as a "saved" workspace.
 * - If not found, sets the first-visit sample marked as `isExample`.
 * - `save()` debounces writes to IndexedDB so only the latest state is
 *   persisted after an idle delay. A cleared input is written at once.
 * - Writes and deletes run one after another, so a delete never loses against a
 *   save that is still running.
 * - Storage failures never throw — they are surfaced through `loadError` and
 *   silently swallowed on save so core behaviour continues.
 */
export function useWorkspacePersistence(): PersistenceAPI {
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSuspendedRef = useRef(false);
  const clearCountRef = useRef(0);
  const runningWriteRef = useRef<Promise<void> | null>(null);
  const [loadResult, setLoadResult] = useState<LoadResult | null>(null);
  const [loadError, setLoadError] = useState(false);

  // Load saved workspace on mount
  useEffect(() => {
    let cancelled = false;

    get<WorkspaceState>(STORAGE_KEY)
      .then((saved) => {
        if (cancelled) return;

        if (hasClearedMarker() && !saved?.isCleared) {
          setLoadResult(clearedResult(saved));
        } else if (saved?.input || saved?.isCleared) {
          setLoadResult({ kind: "saved", state: saved });
        } else {
          setLoadResult({
            kind: "first-visit",
            isExample: true,
            state: {
              ...INITIAL_WORKSPACE_STATE,
              input: SAMPLE_JSON,
              inputSize: SAMPLE_JSON.length,
            },
          });
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError(true);
        if (hasClearedMarker()) {
          setLoadResult(clearedResult(undefined));
          return;
        }
        // Fall back to first-visit sample when storage is unavailable
        setLoadResult({
          kind: "first-visit",
          isExample: true,
          state: {
            ...INITIAL_WORKSPACE_STATE,
            input: SAMPLE_JSON,
            inputSize: SAMPLE_JSON.length,
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Starts at once when nothing is running, otherwise after the running write
  const enqueueWrite = useCallback((write: () => Promise<void>): Promise<void> => {
    const running = runningWriteRef.current;
    const next = (running === null ? write() : running.then(write))
      // Storage failure must never break core behaviour
      .catch(() => undefined)
      .then(() => {
        if (runningWriteRef.current === next) runningWriteRef.current = null;
      });
    runningWriteRef.current = next;
    return next;
  }, []);

  const cancelPendingSave = useCallback((): void => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  // Debounced save
  const save = useCallback(
    (state: WorkspaceState): void => {
      cancelPendingSave();
      if (isSuspendedRef.current) return;

      if (state.isCleared) {
        clearCountRef.current += 1;
        setClearedMarker(true);
      }
      // A write that started before a newer Clear must keep the marker
      const clearCount = clearCountRef.current;
      const dropMarker = (): void => {
        if (clearCountRef.current === clearCount) setClearedMarker(false);
      };

      if (getEncodedByteSize(state.input) > MAX_PERSISTED_INPUT_BYTES) {
        void enqueueWrite(async () => {
          await del(STORAGE_KEY);
          dropMarker();
        });
        return;
      }

      const write = (): void => {
        void enqueueWrite(async () => {
          await set(STORAGE_KEY, { ...state, lastValidJson: null });
          dropMarker();
        });
      };

      // A reload right after Clear must not bring the input back
      if (state.isCleared) {
        write();
        return;
      }

      saveTimerRef.current = setTimeout(write, IDLE_SAVE_DELAY_MS);
    },
    [cancelPendingSave, enqueueWrite],
  );

  // Clear saved workspace
  const clearSaved = useCallback((): Promise<void> => {
    isSuspendedRef.current = true;
    cancelPendingSave();
    return enqueueWrite(async () => {
      await del(STORAGE_KEY);
      setClearedMarker(false);
    });
  }, [cancelPendingSave, enqueueWrite]);

  const markEdited = useCallback((): void => {
    isSuspendedRef.current = false;
  }, []);

  return { loadResult, loadError, clearSaved, markEdited, save };
}
