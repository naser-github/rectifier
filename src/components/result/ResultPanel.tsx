import { Code, Copy, Download } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode, type Ref } from "react";
import type { ResultDocument } from "../../domain/result";
import type { TreeRow } from "../../domain/tree";
import { useDownload } from "../../hooks/useDownload";
import { cn } from "../../lib/cn";
import { DisabledReason } from "../ui/DisabledReason";
import { IconButton } from "../ui/IconButton";
import { Panel } from "../ui/Panel";
import { Toast } from "../ui/Toast";
import { CodeResultView } from "./CodeResultView";
import { ObjectResultView } from "./ObjectResultView";
import { TreeResultView } from "./TreeResultView";

type ViewMode = "code" | "tree" | "object";

const STATUS_LABELS: Readonly<Record<ResultDocument["action"], string>> = {
  beautify: "Beautified",
  minify: "Minified",
  repair: "Repaired",
  "convert-yaml": "YAML",
  "convert-xml": "XML",
  "convert-csv": "CSV",
  "schema-check": "Schema checked",
};

const NO_RESULT_REASON = "Create a result first.";
const JSON_ONLY_REASON = "Only JSON results have Tree and Object views.";
const COPY_FAILED_MESSAGE = "Could not copy. Select the text and copy it yourself.";

interface ResultPanelProps {
  readonly result: ResultDocument | null;
  readonly resultError?: string | null;
  readonly lastValidJson?: string | null;
  readonly isResultInvalid?: boolean;
  readonly documentGeneration?: number;
  readonly onResultEdit?: (result: ResultDocument) => void;
  /** Rows of Tree and Object views, and the result text they belong to. */
  readonly tree?: {
    readonly text: string;
    readonly rows: readonly TreeRow[] | null;
    readonly error?: string;
  } | null;
  readonly onRequestTree?: (text: string) => void;
  /** The area under the header, for moving focus to a new result. */
  readonly viewRef?: Ref<HTMLDivElement>;
}

/**
 * Result panel with Code, Tree, and Object views plus Copy and Download.
 * Converted formats (YAML/XML/CSV) only show the Code view.
 */
export function ResultPanel({
  result,
  resultError = null,
  lastValidJson = null,
  isResultInvalid = false,
  documentGeneration = 0,
  onResultEdit,
  tree = null,
  onRequestTree,
  viewRef,
}: ResultPanelProps): ReactNode {
  const [viewMode, setViewMode] = useState<ViewMode>("code");
  // A new id restarts the toast when the same action is done again.
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  // What the panel showed when the copy failed; anything newer drops the error.
  const [copyFailure, setCopyFailure] = useState<{
    readonly result: ResultDocument;
    readonly resultError: string | null;
  } | null>(null);
  // A new repair opens as text, where the change is easy to check.
  const [seenGeneration, setSeenGeneration] = useState(documentGeneration);
  if (seenGeneration !== documentGeneration) {
    setSeenGeneration(documentGeneration);
    if (result?.action === "repair") setViewMode("code");
  }
  const closeToast = useCallback((): void => {
    setToast(null);
  }, []);
  const download = useDownload();
  const invalidEditMessage = !isResultInvalid
    ? null
    : lastValidJson !== null
      ? "Edited result is invalid JSON. Tree and Object views still show the last valid result."
      : "Edited result is invalid JSON. Fix it in Code view to use Tree and Object views.";
  const copyMessage =
    copyFailure !== null &&
    copyFailure.result === result &&
    copyFailure.resultError === resultError
      ? COPY_FAILED_MESSAGE
      : null;
  const message = copyMessage ?? resultError ?? invalidEditMessage;
  const errorMessage = message !== null && (
    <p
      role="alert"
      className="border-t border-line bg-white/70 px-3 py-2 text-xs font-semibold text-red-accent"
    >
      {message}
    </p>
  );

  // Only JSON has Tree and Object views.
  const isJson = result?.format === "json";
  const shownView = isJson ? viewMode : "code";
  const viewSource = lastValidJson ?? (isResultInvalid ? null : (result?.text ?? null));
  const wantedText = shownView === "code" ? null : viewSource;
  const builtText = tree?.text ?? null;

  useEffect(() => {
    if (wantedText !== null && wantedText !== builtText) onRequestTree?.(wantedText);
  }, [wantedText, builtText, onRequestTree]);

  const rows = wantedText !== null && tree?.text === wantedText ? tree.rows : undefined;
  const notice = (text: string) => (
    <p className="min-h-0 flex-1 bg-white/50 p-6 text-center text-xs text-muted">
      {text}
    </p>
  );
  const renderRows = (view: (built: readonly TreeRow[]) => ReactNode): ReactNode => {
    if (rows === null && tree?.error !== undefined) return notice(tree.error);
    if (viewSource === null || rows === null) {
      return notice("Fix the JSON in Code view first.");
    }
    return rows === undefined ? notice("Building view\u2026") : view(rows);
  };

  const showToast = (text: string): void => {
    setToast((previous) => ({ id: (previous?.id ?? 0) + 1, message: text }));
  };

  const handleCopy = async (): Promise<void> => {
    if (!result) return;
    setCopyFailure(null);
    setToast(null);
    try {
      await navigator.clipboard.writeText(result.text);
      showToast("Result copied");
    } catch {
      setCopyFailure({ result, resultError });
    }
  };

  const handleDownload = (): void => {
    if (!result) return;
    setCopyFailure(null);
    download(result.text, result.format);
    showToast("Download started");
  };

  const handleCodeChange = (text: string): void => {
    if (result) onResultEdit?.({ ...result, text });
  };

  const viewReason = (mode: ViewMode): string => {
    if (!result) return NO_RESULT_REASON;
    return isJson || mode === "code" ? "" : JSON_ONLY_REASON;
  };
  const resultReason = result ? "" : NO_RESULT_REASON;

  return (
    <Panel
      title="Result"
      {...(result ? { status: STATUS_LABELS[result.action] } : {})}
      className="h-full min-h-0"
      actions={
        <>
          <div className="flex items-center gap-1">
            {(["code", "tree", "object"] as const).map((mode) => {
              const reason = viewReason(mode);
              const isShown = result !== null && shownView === mode;
              return (
                <DisabledReason key={mode} reason={reason} side="bottom">
                  <button
                    type="button"
                    disabled={reason !== ""}
                    aria-pressed={isShown}
                    onClick={() => {
                      setCopyFailure(null);
                      setViewMode(mode);
                    }}
                    className={cn(
                      "min-h-10 min-w-10 rounded-sm border px-2 text-xs font-extrabold uppercase transition-colors lg:min-h-8",
                      isShown
                        ? "border-black bg-black text-white"
                        : "border-line bg-white text-muted hover:bg-paper hover:text-black",
                      reason !== "" && "pointer-events-none opacity-50",
                    )}
                    aria-label={`${mode} view`}
                  >
                    {mode}
                  </button>
                </DisabledReason>
              );
            })}
          </div>
          <div className="flex items-center gap-1">
            <DisabledReason reason={resultReason} side="bottom">
              <IconButton
                icon={<Copy size={14} />}
                label="Copy result"
                {...(result ? { tooltip: "Copy result" } : {})}
                disabled={!result}
                tooltipSide="bottom"
                onClick={() => {
                  void handleCopy();
                }}
              />
            </DisabledReason>
            <DisabledReason reason={resultReason} side="bottom">
              <IconButton
                icon={<Download size={14} />}
                label="Download result"
                {...(result ? { tooltip: "Download result" } : {})}
                disabled={!result}
                tooltipSide="bottom"
                onClick={handleDownload}
              />
            </DisabledReason>
          </div>
        </>
      }
    >
      {result ? (
        <div
          ref={viewRef}
          role="region"
          aria-label="Result view"
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-accent"
        >
          {shownView === "code" && (
            <CodeResultView
              key={documentGeneration}
              text={result.text}
              format={result.format}
              onChange={handleCodeChange}
            />
          )}
          {shownView === "tree" &&
            renderRows((built) => <TreeResultView rows={built} />)}
          {shownView === "object" &&
            renderRows((built) => <ObjectResultView rows={built} />)}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center bg-white/50 p-6 text-center">
          <div className="flex flex-col items-center">
            <span className="mb-3 grid size-11 place-items-center rounded-full border border-line">
              <Code size={18} aria-hidden="true" />
            </span>
            <p className="text-sm font-extrabold">No result yet</p>
            <p className="mt-2 max-w-64 text-xs leading-5 text-muted">
              Use an action to create formatted or repaired JSON.
            </p>
          </div>
        </div>
      )}
      {errorMessage}
      {toast && <Toast key={toast.id} message={toast.message} onClose={closeToast} />}
    </Panel>
  );
}
