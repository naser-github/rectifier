import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useMemo, useState, type RefObject } from "react";

import type { TreeRow } from "../../domain/tree";

/** Rows mounted before the scroll box has a measured size. */
const UNMEASURED_ROW_LIMIT = 30;

/** Indices of the rows that are not inside a collapsed object or array. */
export function visibleRowIndices(
  rows: readonly TreeRow[],
  collapsed: ReadonlySet<number>,
): number[] {
  const visible: number[] = [];
  let index = 0;
  while (index < rows.length) {
    visible.push(index);
    index = collapsed.has(index) ? (rows[index]?.end ?? index + 1) : index + 1;
  }
  return visible;
}

const NONE: ReadonlySet<number> = new Set();

/** A row holds its toggle, so it is as high as a control: 32px, 40px on phones. */
const rowHeightNow = (): number =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(max-width: 1023px)").matches
    ? 40
    : 32;

/** An empty member name is written out; only the root has no name. */
export const rowKeyLabel = (row: TreeRow): string =>
  row.key === "" && row.depth > 0 ? '""' : row.key;

export const collapsedText = (kind: TreeRow["kind"]): string =>
  kind === "array" ? "[\u2026]" : "{\u2026}";

/**
 * Collapse state and virtual rows for a result view. A row is identified by its
 * position, so equal or dotted keys never share state. New rows start open.
 */
export function useTreeRows(
  rows: readonly TreeRow[],
  parentRef: RefObject<HTMLDivElement | null>,
) {
  const rowHeight = rowHeightNow();
  const [state, setState] = useState({ rows, collapsed: NONE });
  const collapsed = state.rows === rows ? state.collapsed : NONE;

  const toggle = useCallback(
    (index: number): void => {
      setState((previous) => {
        const next = new Set(previous.rows === rows ? previous.collapsed : NONE);
        if (!next.delete(index)) next.add(index);
        return { rows, collapsed: next };
      });
    },
    [rows],
  );

  const visible = useMemo(() => visibleRowIndices(rows, collapsed), [rows, collapsed]);

  // TanStack Virtual returns mutable instance functions; React Compiler cannot safely memoize this hook.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 10,
  });
  const measured = virtualizer.getVirtualItems();
  const placed =
    measured.length > 0
      ? measured
      : visible.slice(0, UNMEASURED_ROW_LIMIT).map((_, position) => ({
          index: position,
          size: rowHeight,
          start: position * rowHeight,
        }));

  return {
    collapsed,
    toggle,
    totalSize: virtualizer.getTotalSize(),
    items: placed.map(({ index, size, start }) => ({
      index: visible[index] ?? 0,
      size,
      start,
    })),
  };
}
