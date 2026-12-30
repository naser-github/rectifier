import { Trash2, Upload } from "lucide-react";
import type { ReactNode } from "react";
import type { Diagnostic, SourcePosition } from "../../domain/diagnostics";
import type { ValidationState } from "../../domain/workspace";
import { IconButton } from "../ui/IconButton";
import { Panel } from "../ui/Panel";
import { InputEditor, type InputEditorHandle } from "./InputEditor";

interface InputPanelProps {
  readonly input: string;
  readonly documentGeneration?: number;
  readonly diagnostics: readonly Diagnostic[];
  readonly validationState: ValidationState;
  readonly isExample: boolean;
  readonly sizeError: string | null;
  /** The Result panel holds a repair of this input. */
  readonly isRepaired?: boolean;
  readonly editorRef?: React.RefObject<InputEditorHandle | null>;
  readonly onInputChange: (text: string) => void;
  readonly onOversizeInput?: () => void;
  readonly onUpload: () => void;
  readonly onClear: () => void;
  readonly onFocusLocation?: (position: SourcePosition) => void;
}

export function InputPanel({
  input,
  documentGeneration = 0,
  diagnostics,
  validationState,
  isExample,
  sizeError,
  isRepaired = false,
  editorRef,
  onInputChange,
  onOversizeInput,
  onUpload,
  onClear,
}: InputPanelProps): ReactNode {
  const statusText = getStatusText({
    input,
    validationState,
    diagnostics,
    isExample,
    sizeError,
    isRepaired,
  });

  return (
    <Panel
      title="Input JSON"
      status={statusText}
      className="h-full min-h-0"
      actions={
        <>
          <IconButton
            icon={<Upload size={15} />}
            label="Upload JSON"
            tooltip="Upload a .json file"
            tooltipSide="bottom"
            onClick={onUpload}
          />
          <IconButton
            icon={<Trash2 size={15} />}
            label="Clear input"
            tooltip="Clear input"
            tooltipSide="bottom"
            onClick={onClear}
          />
        </>
      }
    >
      <div className="relative min-h-0 flex-1 bg-white/50">
        <InputEditor
          key={documentGeneration}
          ref={editorRef}
          value={input}
          onChange={onInputChange}
          onOversize={onOversizeInput}
          diagnostics={diagnostics}
          isExample={isExample}
        />
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Status display helpers
// ---------------------------------------------------------------------------

function getStatusText({
  input,
  validationState,
  diagnostics,
  isExample,
  sizeError,
  isRepaired,
}: {
  readonly input: string;
  readonly validationState: ValidationState;
  readonly diagnostics: readonly Diagnostic[];
  readonly isExample: boolean;
  readonly sizeError: string | null;
  readonly isRepaired: boolean;
}): string {
  if (sizeError !== null) {
    return "Input too large";
  }

  if (!input) {
    return "No input";
  }

  if (validationState === "failed") {
    return "Check failed";
  }

  if (isExample) {
    return "Example JSON";
  }

  if (validationState !== "validated") {
    return "Checking JSON…";
  }

  const confirmedCount = diagnostics.filter(
    (d) => d.reliability === "confirmed",
  ).length;

  if (confirmedCount > 0) {
    if (isRepaired) return "Repaired in Result";
    return `${String(confirmedCount)} validation error${confirmedCount === 1 ? "" : "s"}`;
  }

  return "Valid JSON";
}
