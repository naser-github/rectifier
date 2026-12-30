/**
 * Error Tray — lists confirmed diagnostics with message, line and column, an
 * explanation and the repair status of each, one page at a time.
 *
 * Each item is a keyboard-activatable button. Activating it calls
 * `onFocusLocation` with the diagnostic's source position so the editor
 * can scroll to and highlight the exact error location.
 *
 * Accessibility (PRD §16, AGENTS.md §11):
 * - Error state is communicated via text (message + location), not color alone.
 * - Each button has an accessible name derived from the error message.
 * - Focus states are visible via the global button:focus-visible outline rule.
 * - The list uses <ul>/<li> for semantic structure.
 */

import { useId, useState, type ReactElement } from "react";

import {
  MAX_DIAGNOSTICS,
  type Diagnostic,
  type DiagnosticRepairState,
  type SourcePosition,
} from "../../domain/diagnostics";
import { cn } from "../../lib/cn";
import { pageAt } from "../../lib/paging";
import { PageButtons } from "../ui/PageButtons";

export interface ErrorTrayProps {
  /** Diagnostics to display — caller should pass only confirmed ones, but the
   *  tray filters to confirmed itself for safety. */
  readonly diagnostics: readonly Diagnostic[];
  /** Called when the user activates an error item. */
  readonly onFocusLocation: (position: SourcePosition) => void;
  /** Replaces the repair status of every error. */
  readonly status?: string;
}

// Without the words "Repair JSON": only the action button may carry its name.
const REPAIR_STATUS: Readonly<Record<DiagnosticRepairState, string | null>> = {
  blocked: "Repair cannot run until the errors marked “Fix this by hand” are fixed.",
  eligible: "Repair may fix this. You review the change first.",
  likely: "Repair can suggest a fix. Check it carefully.",
  manual: "Fix this by hand.",
  "not-applicable": null,
};

const SHORT_STATUS: Readonly<Record<DiagnosticRepairState, string | null>> = {
  blocked: "Blocked",
  eligible: "Safe fix",
  likely: "Check fix",
  manual: "By hand",
  "not-applicable": null,
};

export function ErrorTray({
  diagnostics,
  onFocusLocation,
  status: sharedStatus,
}: ErrorTrayProps): ReactElement | null {
  const listId = useId();
  const [page, setPage] = useState(0);
  // The row that shows its explanation, counted over all errors.
  const [selected, setSelected] = useState(0);
  const confirmed = diagnostics.filter((d) => d.reliability === "confirmed");

  if (confirmed.length === 0) {
    return null;
  }

  const shown = pageAt(confirmed.length, page);
  const open = selected >= shown.start && selected < shown.end ? selected : shown.start;
  const rows = confirmed.slice(shown.start, shown.end);

  return (
    <div className="flex flex-col gap-1">
      {diagnostics.length >= MAX_DIAGNOSTICS && (
        <p className="text-xs font-semibold">
          Only the first {MAX_DIAGNOSTICS.toLocaleString("en-US")} errors are listed.
        </p>
      )}
      <PageButtons
        count={confirmed.length}
        item="error"
        page={shown}
        onSelect={setPage}
      />
      <ul
        // A new page starts at its top.
        key={shown.index}
        role="list"
        className="flex flex-col p-1"
        aria-label="Validation errors"
      >
        {rows.map((d, index) => {
          const rowId = `${listId}-${String(shown.start + index)}`;
          const status = sharedStatus ?? REPAIR_STATUS[d.repairState];
          return (
            <li key={`${d.code}-${String(d.position.offset)}-${String(index)}`}>
              <button
                type="button"
                aria-label={`Error: ${d.message} Line ${String(d.position.line)}, Col ${String(d.position.column)}`}
                aria-describedby={`${rowId}-explanation ${rowId}-status`}
                aria-expanded={open === shown.start + index}
                className={cn(
                  "flex min-h-10 w-full items-start gap-2 rounded px-2 py-1 text-left text-sm hover:bg-black/5 lg:min-h-8",
                  open === shown.start + index && "bg-black/5",
                )}
                onClick={() => {
                  setSelected(shown.start + index);
                  onFocusLocation(d.position);
                }}
              >
                {/* Non-color error indicator: text prefix (PRD §16) */}
                <span
                  className="shrink-0 font-semibold text-red-accent"
                  aria-hidden="true"
                >
                  ✕
                </span>
                <span className="flex min-w-0 flex-1 flex-col break-words">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {d.message}
                    </span>
                    <span className="text-xs text-muted">
                      Line {d.position.line}, Col {d.position.column}
                    </span>
                    <span className="ml-auto text-xs font-semibold">
                      {sharedStatus ?? SHORT_STATUS[d.repairState]}
                    </span>
                  </span>
                  <span className={open === shown.start + index ? "text-xs" : "hidden"}>
                    <span id={`${rowId}-explanation`} className="block">
                      {d.explanation}
                    </span>
                    <span id={`${rowId}-status`} className="block font-semibold">
                      {status}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
