import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { RepairAssumption, RepairCandidate } from "../../domain/repair";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { DisabledReason } from "../ui/DisabledReason";
import { AssumptionBox } from "./AssumptionBox";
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
  /** The assumption that the comparison of its choice shows. */
  const [shown, setShown] = useState<{
    readonly assumption: RepairAssumption;
    readonly choiceId: string;
  }>();
  /** The radio that was just selected, and where it stood on the screen. */
  const pressed = useRef<{ readonly radio: Element; readonly top: number }>(undefined);
  const baseId = useId();

  // The comparison of the choice before it closes, which may stand above.
  useLayoutEffect(() => {
    if (pressed.current === undefined) return;
    const { radio, top } = pressed.current;
    const body = radio.closest("[data-dialog-body]");
    if (body) body.scrollTop += radio.getBoundingClientRect().top - top;
    pressed.current = undefined;
  }, [selectedId]);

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
          const isLikely = choice.assumptions.length > 0;
          const shownHere = shown?.choiceId === choice.id ? shown : undefined;
          const hasComparison = isSelected || shownHere !== undefined;
          const hasExcerpt = selected === undefined && !hasComparison;
          const hasWarning = choice.warning === "cut-file";
          const excerptId = `${baseId}-excerpt-${String(index)}`;
          const headingId = `${baseId}-assumptions-${String(index)}`;
          const warningId = `${baseId}-warning-${String(index)}`;
          const describedBy = [
            hasWarning && warningId,
            isLikely && headingId,
            hasExcerpt && excerptId,
          ]
            .filter(Boolean)
            .join(" ");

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
                  onChange={({ currentTarget }) => {
                    pressed.current = {
                      radio: currentTarget,
                      top: currentTarget.getBoundingClientRect().top,
                    };
                    setSelectedId(choice.id);
                    setShown(shownHere);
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
              {isLikely && (
                <AssumptionBox
                  candidate={choice}
                  headingId={headingId}
                  input={input}
                  shown={shownHere?.assumption}
                  // Looking at an assumption selects nothing.
                  onShow={(assumption) => {
                    setShown({ assumption, choiceId: choice.id });
                  }}
                />
              )}
              {hasExcerpt && <Excerpt input={input} choice={choice} id={excerptId} />}
              {hasComparison && (
                <RepairDiff
                  input={input}
                  edits={choice.edits}
                  isLikely={isLikely}
                  shown={shownHere}
                />
              )}
            </div>
          );
        })}
      </div>

      {manualGuidance && (
        <p className="mt-4 text-xs leading-relaxed text-muted">{manualGuidance}</p>
      )}
    </Dialog>
  );
}
