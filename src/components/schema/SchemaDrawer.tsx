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
import { useCallback, useRef, type ReactNode } from "react";
import type { Diagnostic } from "../../domain/diagnostics";
import type { SchemaDraft, SchemaStatus } from "../../domain/workspace";
import { DisabledReason } from "../ui/DisabledReason";
import { IconButton } from "../ui/IconButton";
import { cn } from "../../lib/cn";

interface SchemaDrawerProps {
  readonly open: boolean;
  readonly schemaText: string;
  readonly schemaStatus: SchemaStatus;
  readonly schemaDiagnostics: readonly Diagnostic[];
  readonly schemaWarnings: readonly string[];
  readonly schemaDraft: SchemaDraft | null;
  readonly eligible: boolean;
  readonly eligibilityReason: string;
  readonly onToggle: () => void;
  readonly onSchemaTextChange: (text: string) => void;
  readonly onSchemaUpload: (file: File) => void;
  readonly onCheckSchema: () => void;
  readonly onClear: () => void;
}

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
  onToggle,
  onSchemaTextChange,
  onSchemaUpload,
  onCheckSchema,
  onClear,
}: SchemaDrawerProps): ReactNode {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const status = STATUS_TEXT[schemaStatus];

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
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          "absolute right-0 top-1/2 -translate-y-1/2 -mr-[1px] min-h-24 rounded-l-[5px] border border-line bg-paper px-2.5 text-[11px] font-extrabold uppercase tracking-wider text-muted transition-colors hover:bg-white hover:text-black",
          open && "bg-white text-black",
        )}
        style={{ writingMode: "vertical-rl" }}
      >
        Schema
      </button>

      {open && (
        <div className="flex max-h-[60dvh] w-full shrink-0 flex-col overflow-y-auto border-l border-line bg-paper p-3 pr-11 sm:w-72 sm:pr-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-muted">
              JSON Schema
            </span>
            <IconButton
              icon={<X size={14} />}
              label="Close schema drawer"
              onClick={onToggle}
            />
          </div>

          <textarea
            value={schemaText}
            onChange={(e) => {
              onSchemaTextChange(e.target.value);
            }}
            placeholder="Paste or upload a JSON Schema..."
            className="min-h-[120px] flex-1 shrink-0 resize-none rounded-sm border border-line bg-white p-2 font-code text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-red-accent"
          />

          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={handleFileSelected}
          />

          <div className="mt-2 flex items-center gap-1">
            <IconButton
              icon={<Upload size={14} />}
              label="Upload schema"
              tooltip="Upload a .json schema"
              onClick={handleUpload}
            />
            <IconButton
              icon={<X size={14} />}
              label="Clear schema"
              tooltip="Clear schema"
              onClick={onClear}
            />
          </div>

          <div className="mt-3">
            <DisabledReason reason={eligibilityReason}>
              <button
                type="button"
                disabled={!eligible}
                onClick={onCheckSchema}
                className={cn(
                  "w-full rounded-sm border px-3 py-1.5 text-xs font-extrabold transition-colors",
                  eligible
                    ? "border-line bg-white hover:bg-paper"
                    : "pointer-events-none border-line bg-white opacity-40",
                )}
              >
                Check Schema
              </button>
            </DisabledReason>
          </div>

          <div
            role="status"
            aria-label="Schema check result"
            className="mt-3 space-y-1 break-words text-[11px] leading-relaxed"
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
      )}
    </>
  );
}
