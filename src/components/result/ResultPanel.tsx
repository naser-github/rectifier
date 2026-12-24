import { Copy, Download } from "lucide-react";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import type { ResultDocument } from "../../domain/result";
import type { TreeRow } from "../../domain/tree";
import { useDownload } from "../../hooks/useDownload";
import { cn } from "../../lib/cn";
import { IconButton } from "../ui/IconButton";
import { Panel } from "../ui/Panel";
import { CodeResultView } from "./CodeResultView";
import { ObjectResultView } from "./ObjectResultView";
import { TreeResultView } from "./TreeResultView";

type ViewMode = "code" | "tree" | "object";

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
  const [copied, setCopied] = useState(false);
  const download = useDownload();
  const invalidEditMessage = !isResultInvalid
    ? null
    : lastValidJson !== null
      ? "Edited result is invalid JSON. Tree and Object views still show the last valid result."
      : "Edited result is invalid JSON. Fix it in Code view to use Tree and Object views.";
  const message = resultError ?? invalidEditMessage;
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

  if (!result) {
    return (
      <Panel title="Result" className="h-full min-h-0">
        <div className="grid min-h-0 flex-1 place-items-center bg-white/50 p-6 text-center">
          <div>
            <p className="text-sm font-extrabold">No result yet</p>
            <p className="mt-2 max-w-64 text-xs leading-5 text-muted">
              Use an action to create formatted or repaired JSON.
            </p>
          </div>
        </div>
        {errorMessage}
      </Panel>
    );
  }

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

  const handleCopy = (): void => {
    navigator.clipboard.writeText(result.text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  const handleDownload = (): void => {
    download(result.text, result.format);
  };

  const handleCodeChange = (text: string): void => {
    onResultEdit?.({ ...result, text });
  };

  return (
    <Panel
      title="Result"
      status={result.action}
      className="h-full min-h-0"
      actions={
        <>
          {(["code", "tree", "object"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              disabled={!isJson && mode !== "code"}
              onClick={() => {
                setViewMode(mode);
              }}
              className={cn(
                "rounded-sm px-2 py-0.5 text-[11px] font-extrabold uppercase transition-colors",
                shownView === mode
                  ? "bg-black text-white"
                  : "text-muted hover:bg-black/5 hover:text-black",
                !isJson && mode !== "code" && "pointer-events-none opacity-40",
              )}
              aria-label={`${mode} view`}
            >
              {mode}
            </button>
          ))}
          <IconButton
            icon={<Copy size={14} />}
            label="Copy result"
            tooltip={copied ? "Copied!" : "Copy result"}
            onClick={handleCopy}
          />
          {copied && (
            <span role="status" className="sr-only">
              Copied result
            </span>
          )}
          <IconButton
            icon={<Download size={14} />}
            label="Download result"
            tooltip="Download result"
            onClick={handleDownload}
          />
        </>
      }
    >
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
        {shownView === "tree" && renderRows((built) => <TreeResultView rows={built} />)}
        {shownView === "object" &&
          renderRows((built) => <ObjectResultView rows={built} />)}
      </div>
      {errorMessage}
    </Panel>
  );
}
