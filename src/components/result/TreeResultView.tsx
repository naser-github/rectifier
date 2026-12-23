import { useCallback, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { TreeRow } from "../../domain/tree";
import { useTreeRows } from "./treeRows";
import { cn } from "../../lib/cn";

interface TreeResultViewProps {
  readonly rows: readonly TreeRow[];
}

export function TreeResultView({ rows }: TreeResultViewProps): ReactNode {
  const parentRef = useRef<HTMLDivElement>(null);
  const { collapsed, toggle, totalSize, items } = useTreeRows(rows, parentRef, 24);

  const handleToggleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle(index);
    },
    [toggle],
  );

  return (
    <div
      ref={parentRef}
      className="h-full min-h-0 flex-1 overflow-auto bg-white/50 font-code text-xs"
    >
      <div
        style={{
          height: String(totalSize) + "px",
          position: "relative" as const,
        }}
      >
        {items.map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;
          const isContainer = row.kind !== "value";
          const isCollapsed = collapsed.has(virtualRow.index);
          return (
            <div
              key={virtualRow.index}
              data-testid="result-row"
              style={{
                position: "absolute" as const,
                top: 0,
                left: 0,
                width: "100%",
                height: String(virtualRow.size) + "px",
                transform: "translateY(" + String(virtualRow.start) + "px)",
              }}
              className="flex items-center gap-1 border-b border-line/20 px-2 hover:bg-black/5"
            >
              <span
                style={{ paddingLeft: String(row.depth * 16) + "px" }}
                className="min-w-[16px] text-center text-muted select-none"
              >
                {isContainer ? (
                  <button
                    type="button"
                    onClick={function () {
                      toggle(virtualRow.index);
                    }}
                    onKeyDown={(event) => {
                      handleToggleKeyDown(event, virtualRow.index);
                    }}
                    className="size-4 text-xs hover:text-black focus-visible:outline-2 focus-visible:outline-red-accent"
                    aria-label={isCollapsed ? "Expand" : "Collapse"}
                  >
                    {isCollapsed ? "\u25B6" : "\u25BC"}
                  </button>
                ) : (
                  <span className="inline-block size-4" />
                )}
              </span>
              {row.key ? (
                <span className="font-semibold text-muted">{row.key}:</span>
              ) : null}
              <span
                className={cn("truncate", isContainer ? "text-muted" : "text-black")}
              >
                {isContainer
                  ? isCollapsed
                    ? row.kind === "array"
                      ? "[...]"
                      : "{...}"
                    : ""
                  : row.value}
                {isCollapsed && isContainer
                  ? " " + String(row.childCount) + " items"
                  : ""}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
