import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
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

/** Browsers stop laying out an element at about 33.5 million pixels. */
const MAX_SCROLL_HEIGHT = 33_000_000;

/** A row holds its toggle, so it is as high as a control: 32px, 40px on phones. */
const rowHeightNow = (): number =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(max-width: 1023px)").matches
    ? 40
    : 32;

/** An empty member name is written out; only the root has no name. */
export const rowKeyLabel = (row: TreeRow): string =>
  row.key === "" && row.depth > 0 ? '""' : row.key;

/** What a row is called in the names of its buttons. */
export const rowName = (row: TreeRow): string =>
  row.depth === 0 ? "root" : rowKeyLabel(row);

export const collapsedText = (kind: TreeRow["kind"]): string =>
  kind === "array" ? "[\u2026]" : "{\u2026}";

const toggled = (set: ReadonlySet<number>, index: number): ReadonlySet<number> => {
  const next = new Set(set);
  if (!next.delete(index)) next.add(index);
  return next;
};

/**
 * Collapse state and virtual rows for a result view. A row is identified by its
 * position, so equal or dotted keys never share state. New rows start open.
 * Rows may be taller than one line, so each mounted row is measured.
 */
export function useTreeRows(
  rows: readonly TreeRow[],
  parentRef: RefObject<HTMLDivElement | null>,
) {
  const rowHeight = rowHeightNow();
  const [state, setState] = useState({ rows, collapsed: NONE, expanded: NONE });
  const isCurrent = state.rows === rows;
  const collapsed = isCurrent ? state.collapsed : NONE;
  // Long values that are shown in full; they stay so after scrolling away.
  const expanded = isCurrent ? state.expanded : NONE;

  const flip = useCallback(
    (field: "collapsed" | "expanded", index: number): void => {
      setState((previous) => {
        const base =
          previous.rows === rows ? previous : { rows, collapsed: NONE, expanded: NONE };
        return { ...base, [field]: toggled(base[field], index) };
      });
    },
    [rows],
  );
  const toggle = useCallback(
    (index: number): void => {
      flip("collapsed", index);
    },
    [flip],
  );
  const toggleValue = useCallback(
    (index: number): void => {
      flip("expanded", index);
    },
    [flip],
  );

  const visible = useMemo(() => visibleRowIndices(rows, collapsed), [rows, collapsed]);

  // How much taller than one line the measured rows are, counted near the cap only.
  const [extraHeight, setExtraHeight] = useState(0);
  const count = Math.min(
    visible.length,
    Math.floor((MAX_SCROLL_HEIGHT - extraHeight) / rowHeight),
  );
  const isNearCap = visible.length * rowHeight > MAX_SCROLL_HEIGHT / 2;
  const getItemKey = useCallback(
    (position: number) => visible[position] ?? position,
    [visible],
  );

  // TanStack Virtual returns mutable instance functions; React Compiler cannot safely memoize this hook.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    getItemKey,
    // A hidden view, and a test without layout, measures nothing.
    measureElement: (element, entry, instance) =>
      measureElement(element, entry, instance) || rowHeight,
    onChange: (instance) => {
      if (!isNearCap) return;
      let extra = 0;
      for (const size of instance.itemSizeCache.values()) extra += size - rowHeight;
      setExtraHeight(Math.max(0, extra));
    },
    overscan: 10,
  });
  const measured = virtualizer.getVirtualItems();
  const placed =
    measured.length > 0
      ? measured
      : visible.slice(0, UNMEASURED_ROW_LIMIT).map((_, position) => ({
          index: position,
          start: position * rowHeight,
        }));

  return {
    collapsed,
    expanded,
    toggle,
    toggleValue,
    rowHeight,
    measureRow: virtualizer.measureElement,
    totalSize: virtualizer.getTotalSize(),
    shownCount: count,
    totalCount: visible.length,
    items: placed.map(({ index, start }) => ({
      index: visible[index] ?? 0,
      position: index,
      start,
    })),
  };
}
