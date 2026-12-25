import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { DisabledReason } from "../ui/DisabledReason";

export type MobileTab = "input" | "result";

export const RESULT_TAB_ID = "result-tab";

interface MobileWorkspaceTabsProps {
  readonly activeTab: MobileTab;
  readonly onTabChange: (tab: MobileTab) => void;
  readonly hasResult: boolean;
  /** Sits at the end of the tab row without being a tab. */
  readonly trailing?: ReactNode;
}

export function MobileWorkspaceTabs({
  activeTab,
  onTabChange,
  hasResult,
  trailing,
}: MobileWorkspaceTabsProps): ReactNode {
  const tabs: { id: MobileTab; label: string }[] = [
    { id: "input", label: "Input" },
    { id: "result", label: "Result" },
  ];

  return (
    <div className="flex items-center border-b border-line lg:hidden">
      <div role="tablist" aria-label="Workspace tabs" className="flex flex-1">
        {tabs.map(({ id, label }) => {
          const active = activeTab === id;
          const reason = id === "result" && !hasResult ? "Create a result first." : "";
          return (
            <DisabledReason
              key={id}
              reason={reason}
              role="tab"
              side="bottom"
              className="flex-1"
            >
              <button
                // With a reason the wrapper is the tab and this is hidden.
                id={id === "result" ? RESULT_TAB_ID : undefined}
                role="tab"
                aria-selected={active}
                disabled={reason !== ""}
                onClick={() => {
                  onTabChange(id);
                }}
                className={cn(
                  "min-h-10 flex-1 px-4 py-2.5 text-center text-xs font-extrabold transition-colors",
                  active
                    ? "border-b-2 border-red-accent text-black"
                    : "text-muted hover:text-black",
                  reason !== "" && "pointer-events-none opacity-40",
                )}
              >
                {label}
              </button>
            </DisabledReason>
          );
        })}
      </div>
      {trailing}
    </div>
  );
}
