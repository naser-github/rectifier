import { useId, useMemo, useState, type ReactNode } from "react";
import type { RepairCandidate } from "../../domain/repair";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { DisabledReason } from "../ui/DisabledReason";
import { CutFileWarning } from "./CutFileWarning";
import { buildDiff, type DiffLimits } from "./diffParts";
import { RepairDiff, Segment } from "./RepairDiff";

/** The short result shown on each card before a selection. */
const EXCERPT_LIMITS: DiffLimits = { lines: 1, context: 40, pane: 300 };

interface RepairChoiceDialogProps {
  readonly input: string;
  readonly choices: readonly RepairCandidate[];
  readonly manualGuidance: string;
  readonly open: boolean;
  readonly onApply: (selected: RepairCandidate) => void;
  /** Gets the selected choice, when there is one. */
  readonly onEditManually: (selected?: RepairCandidate) => void;
  readonly onClose: () => void;
}

function Excerpt({
  input,
  choice,
  id,
}: {
  readonly input: string;
  readonly choice: RepairCandidate;
  readonly id: string;
}): ReactNode {
  const { parts } = useMemo(
    () => buildDiff(input, choice.edits, EXCERPT_LIMITS),
    [input, choice.edits],
  );

  return (
    <div
      id={id}
      className="whitespace-pre-wrap break-all font-code text-xs leading-relaxed"
    >
      {parts.map((part, index) =>
        part.kind === "gap" ? (
          <span key={index} className="text-muted">
            {" … "}
          </span>
        ) : (
          part.result.map((segment, position) => (
            <Segment key={`${String(index)}-${String(position)}`} segment={segment} />
          ))
        ),
      )}
    </div>
  );
}

/**
 * Shows multiple verified repair candidates when the engine could not
 * determine the intended meaning. The user must select one choice before
 * Apply is enabled. No candidate is pre-selected.
 */
export function RepairChoiceDialog(props: RepairChoiceDialogProps): ReactNode {
  if (!props.open) return null;
  // New choices start with a fresh selection.
  return <ChoiceForm key={props.choices.map((c) => c.id).join(",")} {...props} />;
}

function ChoiceForm({
  input,
  choices,
  manualGuidance,
  open,
  onApply,
  onEditManually,
  onClose,
}: RepairChoiceDialogProps): ReactNode {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const baseId = useId();
  const selected = choices.find((choice) => choice.id === selectedId);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="wide"
      title="Choose a repair"
      description="Rectifier found more than one way to fix this JSON and cannot safely choose the intended meaning. Select the correct structure below."
      actions={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onEditManually(selected);
            }}
          >
            Edit manually
          </Button>
          <DisabledReason
            reason={selected === undefined ? "Select one choice first" : ""}
          >
            <Button
              variant="primary"
              disabled={selected === undefined}
              onClick={() => {
                if (selected !== undefined) onApply(selected);
              }}
            >
              Apply selected fix
            </Button>
          </DisabledReason>
        </>
      }
    >
      <div role="radiogroup" aria-label="Repair choices" className="space-y-2">
        {choices.map((choice, index) => {
          const isSelected = choice.id === selectedId;
          const excerptId = `${baseId}-excerpt-${String(index)}`;
          const warningId = `${baseId}-warning-${String(index)}`;
          // The selected choice has its warning above the comparison.
          const hasWarning = choice.warning === "cut-file" && !isSelected;
          const describedBy = [
            hasWarning ? warningId : "",
            selected === undefined ? excerptId : "",
          ]
            .join(" ")
            .trim();

          return (
            <div
              key={choice.id}
              className={cn(
                "space-y-2 rounded-sm border bg-white p-3",
                isSelected ? "border-red-accent ring-1 ring-red-accent" : "border-line",
              )}
            >
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="radio"
                  name={`${baseId}-choice`}
                  checked={isSelected}
                  onChange={() => {
                    setSelectedId(choice.id);
                  }}
                  aria-describedby={describedBy || undefined}
                  className="size-4 shrink-0 accent-red-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-accent"
                />
                {choice.summary}
              </label>
              {hasWarning && (
                <div id={warningId}>
                  <CutFileWarning />
                </div>
              )}
              {selected === undefined && (
                <Excerpt input={input} choice={choice} id={excerptId} />
              )}
            </div>
          );
        })}
      </div>

      {selected !== undefined && (
        <div className="mt-3 space-y-3">
          {selected.warning === "cut-file" && <CutFileWarning />}
          <RepairDiff input={input} edits={selected.edits} />
        </div>
      )}

      {manualGuidance && (
        <p className="mt-4 text-xs leading-relaxed text-muted">{manualGuidance}</p>
      )}
    </Dialog>
  );
}
