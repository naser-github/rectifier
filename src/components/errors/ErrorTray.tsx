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
import { Button } from "../ui/Button";
import { DisabledReason } from "../ui/DisabledReason";

export interface ErrorTrayProps {
  /** Diagnostics to display — caller should pass only confirmed ones, but the
   *  tray filters to confirmed itself for safety. */
  readonly diagnostics: readonly Diagnostic[];
  /** Called when the user activates an error item. */
  readonly onFocusLocation: (position: SourcePosition) => void;
}

const PAGE_SIZE = 100;

// Without the words "Repair JSON": only the action button may carry its name.
const REPAIR_STATUS: Readonly<Record<DiagnosticRepairState, string | null>> = {
  blocked: "Repair cannot run until the errors marked “Fix this by hand” are fixed.",
  eligible: "Repair may fix this. You review the change first.",
  manual: "Fix this by hand.",
  "not-applicable": null,
};

export function ErrorTray({
  diagnostics,
  onFocusLocation,
}: ErrorTrayProps): ReactElement | null {
  const listId = useId();
  const [page, setPage] = useState(0);
  const confirmed = diagnostics.filter((d) => d.reliability === "confirmed");

  if (confirmed.length === 0) {
    return null;
  }

  // Only one page is in the document, however many errors there are.
  const lastPage = Math.ceil(confirmed.length / PAGE_SIZE) - 1;
  const shownPage = Math.min(page, lastPage);
  const first = shownPage * PAGE_SIZE;
  const rows = confirmed.slice(first, first + PAGE_SIZE);
  const pageButtons = [
    { label: "First errors", text: "First", target: 0 },
    { label: "Previous errors", text: "Previous", target: shownPage - 1 },
    { label: "Next errors", text: "Next", target: shownPage + 1 },
    { label: "Last errors", text: "Last", target: lastPage },
  ];

  return (
    <div className="flex flex-col gap-1">
      {diagnostics.length >= MAX_DIAGNOSTICS && (
        <p className="text-xs font-semibold">
          Only the first {MAX_DIAGNOSTICS.toLocaleString("en-US")} errors are listed.
        </p>
      )}
      {lastPage > 0 && (
        <nav
          aria-label="Error pages"
          className="flex flex-wrap items-center gap-2 text-xs"
        >
          <span aria-live="polite">
            {first + 1}–{first + rows.length} of {confirmed.length}
          </span>
          {pageButtons.map(({ label, text, target }) => {
            const reason =
              target < shownPage || target === 0
                ? shownPage === 0
                  ? "Already on the first page."
                  : ""
                : shownPage === lastPage
                  ? "Already on the last page."
                  : "";
            return (
              <DisabledReason key={label} reason={reason}>
                <Button
                  aria-label={label}
                  className="min-h-10 px-2 py-0.5 text-xs lg:min-h-8"
                  disabled={reason !== ""}
                  onClick={() => {
                    setPage(target);
                  }}
                >
                  {text}
                </Button>
              </DisabledReason>
            );
          })}
        </nav>
      )}
      <ul
        // A new page starts at its top.
        key={shownPage}
        role="list"
        className="flex max-h-40 flex-col gap-1 overflow-y-auto p-1"
        aria-label="Validation errors"
      >
        {rows.map((d, index) => {
          const rowId = `${listId}-${String(first + index)}`;
          const status = REPAIR_STATUS[d.repairState];
          return (
            <li key={`${d.code}-${String(d.position.offset)}-${String(index)}`}>
              <button
                type="button"
                aria-label={`Error: ${d.message} Line ${String(d.position.line)}, Col ${String(d.position.column)}`}
                aria-describedby={`${rowId}-explanation ${rowId}-status`}
                className="flex w-full items-start gap-2 rounded px-2 py-1 text-left text-sm hover:bg-black/5"
                onClick={() => {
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
                <span className="flex min-w-0 flex-col break-words">
                  <span>{d.message}</span>
                  <span className="text-xs text-muted">
                    Line {d.position.line}, Col {d.position.column}
                  </span>
                  <span id={`${rowId}-explanation`} className="text-xs">
                    {d.explanation}
                  </span>
                  <span id={`${rowId}-status`} className="text-xs font-semibold">
                    {status}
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
