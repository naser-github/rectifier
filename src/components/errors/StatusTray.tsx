import { Check } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import {
  MAX_DIAGNOSTICS,
  type Diagnostic,
  type SourcePosition,
} from "../../domain/diagnostics";
import {
  VALIDATION_FAILED_MESSAGE,
  type ValidationState,
} from "../../domain/workspace";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import { DisabledReason } from "../ui/DisabledReason";
import { ErrorTray } from "./ErrorTray";

interface StatusTrayProps {
  readonly hasInput: boolean;
  readonly validationState: ValidationState;
  /** Confirmed errors, in document order. */
  readonly errors: readonly Diagnostic[];
  /** Errors that may only follow from these are not in `errors`. */
  readonly hasUncertainErrors: boolean;
  readonly sizeError: string | null;
  readonly uploadError: string | null;
  readonly onFocusLocation: (position: SourcePosition) => void;
  /** Set while the Result panel holds a repair of this input. */
  readonly repair?: Repair | undefined;
}

interface Repair {
  /** Changes with every new result, which folds the error list again. */
  readonly id: number;
  /** Why the result cannot become the input; empty when it can. */
  readonly blockedReason: string;
  readonly onUseAsInput: () => void;
}

const BUTTON_CLASS = "min-h-10 shrink-0 text-[11px] font-extrabold lg:min-h-8";

const countOf = (errors: readonly Diagnostic[]): string =>
  `${errors.length.toLocaleString("en-US")}${errors.length >= MAX_DIAGNOSTICS ? "+" : ""}`;

interface Summary {
  readonly badge: string;
  readonly title: string;
  readonly detail: string;
  readonly isProblem?: boolean;
}

const summarize = ({
  hasInput,
  validationState,
  errors,
}: Pick<StatusTrayProps, "hasInput" | "validationState" | "errors">): Summary => {
  if (!hasInput) {
    return {
      badge: "\u2014",
      title: "No JSON yet",
      detail: "Paste or upload JSON to start.",
    };
  }
  if (validationState === "failed") {
    return {
      badge: "!",
      title: "Checking stopped",
      detail: VALIDATION_FAILED_MESSAGE,
      isProblem: true,
    };
  }
  const [first] = errors;
  if (first !== undefined) {
    const count = countOf(errors);
    const { line, column } = first.position;
    return {
      badge: count,
      title: `${count} error${errors.length === 1 ? "" : "s"}`,
      detail: `First error at line ${String(line)}, column ${String(column)}.`,
      isProblem: true,
    };
  }
  if (validationState !== "validated") {
    return {
      badge: "\u2026",
      title: "Checking JSON",
      detail: "Actions turn on when the check ends.",
    };
  }
  return {
    badge: "\u2713",
    title: "JSON is valid",
    detail: "Formatting, conversion, schema checking and result views are available.",
  };
};

/** The card below the workspace: what the input check found. */
export function StatusTray({
  hasInput,
  validationState,
  errors,
  hasUncertainErrors,
  sizeError,
  uploadError,
  onFocusLocation,
  repair,
}: StatusTrayProps): ReactNode {
  const { badge, title, detail, isProblem } = summarize({
    hasInput,
    validationState,
    errors,
  });
  const first = errors[0];
  const listId = useId();
  // The repair whose error list the user opened.
  const [openedFor, setOpenedFor] = useState<number | null>(null);
  const repaired = first === undefined ? undefined : repair;
  const isListShown = repaired === undefined || openedFor === repaired.id;
  const goToError = first !== undefined && (
    <Button
      className={BUTTON_CLASS}
      onClick={() => {
        onFocusLocation(first.position);
      }}
    >
      Go to error
    </Button>
  );

  return (
    <section
      aria-label="Validation status"
      className={cn(
        "mx-3 mb-3 shrink-0 rounded-md border bg-white/75 px-[11px] py-[9px] lg:mx-5 lg:mb-[18px]",
        // 530px is the rest of the framed page with a usable workspace (App).
        "lg:max-h-[max(150px,calc(100dvh-530px))] lg:overflow-y-auto",
        (isProblem && repaired === undefined) ||
          sizeError !== null ||
          uploadError !== null
          ? "border-red-accent"
          : "border-line",
      )}
    >
      {repaired === undefined ? (
        <div className="flex items-center gap-[11px]">
          <span
            aria-hidden="true"
            className={cn(
              "grid h-8 min-w-8 shrink-0 place-items-center rounded-[5px] px-1 text-xs font-black text-white",
              isProblem ? "bg-red-accent" : "bg-black",
            )}
          >
            {badge}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold">{title}</p>
            <p className="text-[11px] text-muted">{detail}</p>
          </div>
          {goToError}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-[11px]">
          <Check size={18} aria-hidden="true" className="shrink-0" />
          <p role="status" className="min-w-52 flex-1 text-xs">
            <strong className="font-extrabold">Repaired.</strong> The fixed JSON is in
            Result. Your input still has {countOf(errors)} error
            {errors.length === 1 ? "" : "s"}.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <DisabledReason reason={repaired.blockedReason}>
              <Button
                variant="primary"
                className={BUTTON_CLASS}
                disabled={repaired.blockedReason !== ""}
                onClick={repaired.onUseAsInput}
              >
                Use as input
              </Button>
            </DisabledReason>
            <Button
              className={BUTTON_CLASS}
              aria-expanded={isListShown}
              aria-controls={listId}
              onClick={() => {
                setOpenedFor(isListShown ? null : repaired.id);
              }}
            >
              {isListShown ? "Hide errors" : "Show errors"}
            </Button>
          </div>
        </div>
      )}

      {[uploadError, sizeError].map(
        (message) =>
          message !== null && (
            <p
              key={message}
              role="alert"
              className="mt-2 break-words text-xs font-semibold text-red-accent"
            >
              {message}
            </p>
          ),
      )}

      <div id={listId}>
        {first !== undefined && isListShown && (
          <div className="mt-2">
            {repaired !== undefined && <div className="mb-1">{goToError}</div>}
            {hasUncertainErrors && (
              <p className="mb-1 text-xs">
                More errors may appear after you fix this one.
              </p>
            )}
            <ErrorTray
              diagnostics={errors}
              onFocusLocation={onFocusLocation}
              {...(repaired && { status: "Fixed in Result" })}
            />
          </div>
        )}
      </div>
    </section>
  );
}
