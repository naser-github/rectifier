import { useCallback, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { TreeRow } from "../../domain/tree";
import { useTreeRows } from "./treeRows";
import { cn } from "../../lib/cn";

interface ObjectResultViewProps {
  readonly rows: readonly TreeRow[];
}

export function ObjectResultView({ rows }: ObjectResultViewProps): ReactNode {
  const parentRef = useRef<HTMLDivElement>(null);
  const { collapsed, toggle, totalSize, items } = useTreeRows(rows, parentRef, 32);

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
      className="h-full min-h-0 flex-1 overflow-auto bg-white/50 p-2"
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
              className="flex items-start gap-2 px-2 py-1"
            >
              <span
                style={{ paddingLeft: String(row.depth * 20) + "px", minWidth: "20px" }}
                className="flex-shrink-0 select-none"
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
                    className="size-4 rounded-sm border border-line text-xs leading-none hover:bg-paper focus-visible:outline-2 focus-visible:outline-red-accent"
                    aria-label={isCollapsed ? "Expand" : "Collapse"}
                  >
                    {isCollapsed ? "+" : "\u2212"}
                  </button>
                ) : (
                  <span className="inline-block size-4" />
                )}
              </span>

              <div className="flex-1 overflow-hidden rounded-sm border border-line/30 bg-white px-2 py-1">
                {row.key ? (
                  <span className="mr-2 text-xs font-semibold text-muted">
                    {row.key}
                  </span>
                ) : null}
                <span
                  className={cn("text-xs", isContainer ? "text-muted" : "text-black")}
                >
                  {isContainer
                    ? isCollapsed
                      ? "{ " +
                        String(row.childCount) +
                        " item" +
                        (row.childCount === 1 ? "" : "s") +
                        " }"
                      : ""
                    : row.value}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
