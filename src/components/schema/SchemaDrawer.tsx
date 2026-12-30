import {
  CircleCheck,
  CircleDashed,
  CircleX,
  LoaderCircle,
  OctagonAlert,
  TriangleAlert,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import type { Diagnostic } from "../../domain/diagnostics";
import type { SchemaDraft, SchemaStatus } from "../../domain/workspace";
import { DisabledReason } from "../ui/DisabledReason";
import { IconButton } from "../ui/IconButton";
import { cn } from "../../lib/cn";
import { wrapFocus } from "../../lib/wrapFocus";

interface SchemaDrawerProps {
  readonly open: boolean;
  readonly schemaText: string;
  readonly schemaStatus: SchemaStatus;
  readonly schemaDiagnostics: readonly Diagnostic[];
  readonly schemaWarnings: readonly string[];
  readonly schemaDraft: SchemaDraft | null;
  readonly eligible: boolean;
  readonly eligibilityReason: string;
  /** Below 1024px: a modal sheet, opened from the tab row instead of the edge. */
  readonly modal?: boolean;
  /** The button that opened the drawer; it gets focus back. */
  readonly returnFocusTo?: HTMLElement | null;
  /** Why a schema file was refused, when the tray is out of sight. */
  readonly uploadError?: string | null;
  /** Gets the pressed button, so that focus can go back to it. */
  readonly onToggle: (button: HTMLElement) => void;
  readonly onSchemaTextChange: (text: string) => void;
  readonly onSchemaUpload: (file: File) => void;
  readonly onCheckSchema: () => void;
  readonly onClear: () => void;
}

/** Marks every button that opens the drawer. */
export const SCHEMA_OPENER = "data-schema-opener";

/**
 * Focuses the opener, or another one when the window changed size and the
 * first is now hidden.
 */
const focusOpener = (opener: HTMLElement | null): void => {
  const others = document.querySelectorAll<HTMLElement>(`[${SCHEMA_OPENER}]`);
  for (const button of [opener, ...others]) {
    button?.focus();
    if (button !== null && document.activeElement === button) return;
  }
};

interface StatusText {
  readonly label: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly isProblem?: boolean;
}

const STATUS_TEXT: Readonly<Record<SchemaStatus, StatusText>> = {
  "not-checked": { label: "Not checked yet.", detail: "", icon: CircleDashed },
  checking: { label: "Checking\u2026", detail: "", icon: LoaderCircle },
  valid: {
    label: "Valid",
    detail: "JSON is valid against the schema.",
    icon: CircleCheck,
  },
  warning: {
    label: "Valid with warnings",
    detail: "JSON passes the schema, but the verdict may be wrong.",
    icon: TriangleAlert,
  },
  invalid: {
    label: "Invalid",
    detail: "JSON does not match the schema.",
    icon: CircleX,
    isProblem: true,
  },
  error: {
    label: "Check failed",
    detail: "JSON was not checked.",
    icon: OctagonAlert,
    isProblem: true,
  },
};

export function SchemaDrawer({
  open,
  schemaText,
  schemaStatus,
  schemaDiagnostics,
  schemaWarnings,
  schemaDraft,
  eligible,
  eligibilityReason,
  modal = false,
  returnFocusTo = null,
  uploadError = null,
  onToggle,
  onSchemaTextChange,
  onSchemaUpload,
  onCheckSchema,
  onClear,
}: SchemaDrawerProps): ReactNode {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const status = STATUS_TEXT[schemaStatus];

  useEffect(() => {
    if (!open) return;
    editorRef.current?.focus();
    return () => {
      focusOpener(returnFocusTo);
    };
  }, [open, returnFocusTo]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      const panel = panelRef.current;
      const { target } = event;
      if (panel === null || !(target instanceof Node)) return;
      // Not modal: Escape in the editor or a dialog behind belongs to them.
      if (!panel.contains(target) && target !== document.body) return;
      if (event.key === "Escape") {
        const close = panel.querySelector<HTMLElement>("[data-schema-close]");
        if (close !== null) onToggle(close);
      } else if (event.key === "Tab" && modal) {
        wrapFocus(panel, event);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, modal, onToggle]);

  const handleUpload = useCallback((): void => {
    fileInputRef.current?.click();
  }, []);

  const handleFileSelected = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      const file = e.target.files?.[0];
      if (!file) return;

      onSchemaUpload(file);

      e.target.value = "";
    },
    [onSchemaUpload],
  );

  return (
    <>
      {!modal && (
        <button
          type="button"
          {...{ [SCHEMA_OPENER]: "" }}
          onClick={(e) => {
            onToggle(e.currentTarget);
          }}
          className="absolute right-0 top-[126px] z-20 flex h-[108px] w-[31px] items-center justify-center rounded-l-md border border-r-0 border-black bg-black text-xs font-extrabold uppercase tracking-widest text-white transition-all hover:w-9 hover:bg-red-accent"
          style={{ writingMode: "vertical-rl" }}
        >
          Schema
        </button>
      )}

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal={modal ? true : undefined}
          aria-labelledby={titleId}
          className="absolute inset-y-0 right-0 z-30 flex w-full flex-col border-black bg-paper lg:w-[min(390px,100%)] lg:border-l lg:shadow-[-16px_0_38px_rgba(0,0,0,0.16)]"
        >
          <div className="flex h-[54px] shrink-0 items-center justify-between border-b border-line px-3">
            <h2 id={titleId} className="text-xs font-extrabold">
              JSON Schema
            </h2>
            <IconButton
              data-schema-close=""
              icon={<X size={18} aria-hidden="true" />}
              label="Close schema drawer"
              className="size-10 lg:size-8"
              onClick={(e) => {
                onToggle(e.currentTarget);
              }}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <p className="mb-2.5 text-xs leading-relaxed text-muted">
              Paste optional rules. Schema checking needs valid JSON.
            </p>

            <textarea
              ref={editorRef}
              value={schemaText}
              onChange={(e) => {
                onSchemaTextChange(e.target.value);
              }}
              aria-label="Schema text"
              spellCheck={false}
              placeholder="Paste or upload a JSON Schema..."
              className="placeholder:text-muted block h-[310px] min-h-[240px] w-full resize-none rounded-md border border-line bg-white p-2.5 font-code text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-accent"
            />

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={handleFileSelected}
            />

            <div className="mt-2.5 flex items-center gap-2">
              <IconButton
                icon={<Upload size={16} />}
                label="Upload schema"
                tooltip="Upload a .json schema"
                className="size-10 shrink-0 border border-line bg-white"
                onClick={handleUpload}
              />
              <IconButton
                icon={<X size={16} />}
                label="Clear schema"
                tooltip="Clear schema"
                className="size-10 shrink-0 border border-line bg-white"
                onClick={onClear}
              />
              <DisabledReason reason={eligibilityReason} className="flex-1">
                <button
                  type="button"
                  disabled={!eligible}
                  onClick={onCheckSchema}
                  className={cn(
                    "min-h-10 w-full flex-1 rounded-md border border-black bg-black px-3 text-xs font-extrabold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-accent",
                    !eligible && "pointer-events-none opacity-40",
                  )}
                >
                  Check Schema
                </button>
              </DisabledReason>
            </div>

            {uploadError !== null && (
              <p
                role="alert"
                className="mt-2.5 break-words text-xs font-semibold text-red-accent"
              >
                {uploadError}
              </p>
            )}

            <div
              role="status"
              aria-label="Schema check result"
              className="mt-3 space-y-1 break-words text-xs leading-relaxed"
            >
              <p
                className={cn(
                  "flex items-center gap-1 text-xs font-extrabold",
                  status.isProblem && "text-red-accent",
                )}
              >
                <status.icon size={14} aria-hidden="true" />
                {status.label}
              </p>
              {status.detail !== "" && <p className="text-muted">{status.detail}</p>}
              {schemaDraft !== null && (
                <p className="text-muted">Draft used: {schemaDraft}</p>
              )}
              {schemaDiagnostics.length > 0 && (
                <ul aria-label="Schema errors" className="space-y-1 text-red-accent">
                  {schemaDiagnostics.map((d, i) => (
                    <li key={i}>{d.message}</li>
                  ))}
                </ul>
              )}
              {schemaWarnings.length > 0 && (
                <ul
                  aria-label="Schema warnings"
                  className="list-disc space-y-1 pl-4 text-black"
                >
                  {schemaWarnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
