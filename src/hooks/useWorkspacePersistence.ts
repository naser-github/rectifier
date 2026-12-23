import { get, set, del } from "idb-keyval";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredWorkspace, WorkspaceState } from "../domain/workspace";
import { SAMPLE_JSON } from "../lib/sampleJson";
import { getEncodedByteSize } from "../lib/size";
import {
  parseStoredWorkspace,
  restoreWorkspace,
  toStoredWorkspace,
} from "./storedWorkspace";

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
const clearedResult = (saved: StoredWorkspace | null): LoadResult => ({
  kind: "saved",
  state: restoreWorkspace({
    input: "",
    result: null,
    schemaText: saved?.schemaText ?? "",
    isExample: false,
    isCleared: true,
  }),
});

const firstVisitResult = (schemaText = ""): LoadResult => ({
  kind: "first-visit",
  isExample: true,
  state: restoreWorkspace({
    input: SAMPLE_JSON,
    result: null,
    schemaText,
    isExample: true,
    isCleared: false,
  }),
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
  /**
   * Call on a real user edit. Saving stays off until then after `clearSaved`
   * and after a failed load.
   */
  readonly markEdited: () => void;
  readonly save: (state: WorkspaceState) => void;
}

/**
 * Loads the saved workspace on mount and provides debounced save and clear.
 *
 * - On mount, checks IndexedDB for a saved workspace.
 * - If found, checks the record and restores it as a "saved" workspace.
 * - If the read fails, shows the sample but saves nothing before a real edit.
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
  const hasEditedRef = useRef(false);
  const clearCountRef = useRef(0);
  const runningWriteRef = useRef<Promise<void> | null>(null);
  const [loadResult, setLoadResult] = useState<LoadResult | null>(null);
  const [loadError, setLoadError] = useState(false);

  // Load saved workspace on mount
  useEffect(() => {
    let cancelled = false;

    get<unknown>(STORAGE_KEY)
      .then((record) => {
        if (cancelled) return;

        const saved = parseStoredWorkspace(record);
        if (hasClearedMarker() && !saved?.isCleared) {
          setLoadResult(clearedResult(saved));
        } else if (saved !== null && (saved.input !== "" || saved.isCleared)) {
          setLoadResult({ kind: "saved", state: restoreWorkspace(saved) });
        } else {
          setLoadResult(firstVisitResult(saved?.schemaText));
        }
      })
      .catch(() => {
        if (cancelled) return;
        // The saved record is unknown, so only a real edit may replace it
        if (!hasEditedRef.current) isSuspendedRef.current = true;
        setLoadError(true);
        setLoadResult(hasClearedMarker() ? clearedResult(null) : firstVisitResult());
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

  // A save still waiting belongs to the unmounted workspace
  useEffect(() => cancelPendingSave, [cancelPendingSave]);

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

      // A character is at least one byte, so a long input needs no encoding
      if (
        state.input.length > MAX_PERSISTED_INPUT_BYTES ||
        getEncodedByteSize(state.input) > MAX_PERSISTED_INPUT_BYTES
      ) {
        void enqueueWrite(async () => {
          await del(STORAGE_KEY);
          dropMarker();
        });
        return;
      }

      const write = (): void => {
        void enqueueWrite(async () => {
          await set(STORAGE_KEY, toStoredWorkspace(state));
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
    hasEditedRef.current = true;
    isSuspendedRef.current = false;
  }, []);

  return { loadResult, loadError, clearSaved, markEdited, save };
}
