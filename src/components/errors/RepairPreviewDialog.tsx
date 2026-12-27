import { useId, useState, type ReactNode } from "react";
import type { RepairAssumption, RepairCandidate } from "../../domain/repair";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { AssumptionBox } from "./AssumptionBox";
import { CutFileWarning } from "./CutFileWarning";
import { RepairDiff } from "./RepairDiff";

interface RepairPreviewDialogProps {
  readonly input: string;
  readonly candidate: RepairCandidate;
  readonly open: boolean;
  readonly onAccept: () => void;
  readonly onReject: () => void;
}

/**
 * Shows a before-and-after preview of a single verified repair. The user must
 * accept or reject it. The candidate itself says whether it is safe, so a repair
 * with an assumption can never look like a safe one.
 */
export function RepairPreviewDialog({
  input,
  candidate,
  open,
  onAccept,
  onReject,
}: RepairPreviewDialogProps): ReactNode {
  const [shown, setShown] = useState<{ readonly assumption: RepairAssumption }>();
  const headingId = useId();
  const isLikely = candidate.assumptions.length > 0;

  return (
    <Dialog
      open={open}
      onClose={onReject}
      size="wide"
      title={isLikely ? "Review likely repair" : "Review safe repair"}
      description={candidate.summary}
      actions={
        <>
          <Button variant="secondary" onClick={onReject}>
            Reject
          </Button>
          <Button variant="primary" onClick={onAccept}>
            {isLikely ? "Accept likely repair" : "Accept repair"}
          </Button>
        </>
      }
    >
      {candidate.warning === "cut-file" && (
        <div className="mb-3">
          <CutFileWarning />
        </div>
      )}
      {isLikely && (
        <div className="mb-3">
          <AssumptionBox
            candidate={candidate}
            headingId={headingId}
            input={input}
            shown={shown?.assumption}
            onShow={(assumption) => {
              setShown({ assumption });
            }}
          />
        </div>
      )}
      <RepairDiff
        input={input}
        edits={candidate.edits}
        isLikely={isLikely}
        shown={shown}
      />
    </Dialog>
  );
}
