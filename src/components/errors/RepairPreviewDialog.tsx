import type { ReactNode } from "react";
import type { RepairCandidate } from "../../domain/repair";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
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
 * Shows a before-and-after preview of a single verified safe repair.
 * The user must Accept or Reject the proposed syntax changes.
 */
export function RepairPreviewDialog({
  input,
  candidate,
  open,
  onAccept,
  onReject,
}: RepairPreviewDialogProps): ReactNode {
  return (
    <Dialog
      open={open}
      onClose={onReject}
      size="wide"
      title="Review safe repair"
      description={candidate.summary}
      actions={
        <>
          <Button variant="secondary" onClick={onReject}>
            Reject
          </Button>
          <Button variant="primary" onClick={onAccept}>
            Accept repair
          </Button>
        </>
      }
    >
      {candidate.warning === "cut-file" && (
        <div className="mb-3">
          <CutFileWarning />
        </div>
      )}
      <RepairDiff input={input} edits={candidate.edits} />
    </Dialog>
  );
}
