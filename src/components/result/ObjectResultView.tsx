import { useRef, type ReactNode } from "react";
import type { TreeRow } from "../../domain/tree";
import { RowCapNotice, RowIndent, RowToggle, RowValue } from "./RowParts";
import { rowKeyLabel, useTreeRows } from "./treeRows";
import { cn } from "../../lib/cn";

interface ObjectResultViewProps {
  readonly rows: readonly TreeRow[];
}

/** What a card holds, also while it is closed. */
const containerSummary = ({ kind, childCount }: TreeRow): string => {
  const noun = kind === "array" ? "item" : "key";
  const count = childCount.toLocaleString("en-US");
  return `${kind} \u00b7 ${count} ${noun}${childCount === 1 ? "" : "s"}`;
};

export function ObjectResultView({ rows }: ObjectResultViewProps): ReactNode {
  const parentRef = useRef<HTMLDivElement>(null);
  const view = useTreeRows(rows, parentRef);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-white/50">
      <RowCapNotice shownCount={view.shownCount} totalCount={view.totalCount} />
      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto p-2">
        <div
          style={{
            height: String(view.totalSize) + "px",
            position: "relative" as const,
          }}
        >
          {view.items.map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const isContainer = row.kind !== "value";
            const isCollapsed = view.collapsed.has(item.index);

            return (
              <div
                key={item.index}
                ref={view.measureRow}
                data-index={item.position}
                data-testid="result-row"
                style={{
                  position: "absolute" as const,
                  top: 0,
                  left: 0,
                  width: "100%",
                  minHeight: String(view.rowHeight) + "px",
                  transform: "translateY(" + String(item.start) + "px)",
                }}
                className="flex items-start gap-2 px-2"
              >
                <RowIndent
                  depth={row.depth}
                  className="[--indent:8px] lg:[--indent:20px]"
                >
                  {null}
                </RowIndent>

                <div className="my-[3px] flex min-w-0 flex-1 items-start gap-2 whitespace-pre-wrap rounded-sm border border-line/30 bg-white px-2 py-1 text-xs leading-4 [overflow-wrap:anywhere]">
                  {isContainer && (
                    <RowToggle
                      row={row}
                      isCollapsed={isCollapsed}
                      symbol={isCollapsed ? "+" : "\u2212"}
                      className="-my-1 shrink-0 border border-line/30 leading-none hover:bg-paper"
                      onToggle={() => {
                        view.toggle(item.index);
                      }}
                    />
                  )}
                  <span className={cn("min-w-0 flex-1", isContainer && "lg:py-1")}>
                    {rowKeyLabel(row) ? (
                      <span className="mr-2 font-semibold text-muted">
                        {rowKeyLabel(row)}
                      </span>
                    ) : null}
                    <span className={cn(isContainer ? "text-muted" : "text-black")}>
                      {isContainer ? (
                        containerSummary(row)
                      ) : (
                        <RowValue
                          row={row}
                          isExpanded={view.expanded.has(item.index)}
                          onToggle={() => {
                            view.toggleValue(item.index);
                          }}
                        />
                      )}
                    </span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
