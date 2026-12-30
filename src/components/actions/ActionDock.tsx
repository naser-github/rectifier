import type { ReactNode, Ref } from "react";
import { Hammer, Shrink, WandSparkles } from "lucide-react";
import { DisabledReason } from "../ui/DisabledReason";
import { Tooltip } from "../ui/Tooltip";
import { cn } from "../../lib/cn";
import {
  getActionEligibility,
  getStateLabel,
  type ActionId,
} from "../../state/actionEligibility";
import type { WorkspaceState } from "../../domain/workspace";

interface ActionDockProps {
  readonly state: WorkspaceState;
  readonly onBeautify: () => void;
  readonly onMinify: () => void;
  readonly onConvertToYaml: () => void;
  readonly onConvertToXml: () => void;
  readonly onConvertToCsv: () => void;
  readonly onRepair: () => void;
  readonly repairButtonRef?: Ref<HTMLButtonElement>;
  /** The Result panel holds a repair of this input. */
  readonly isRepaired?: boolean;
}

const FORMAT_ACTIONS: {
  readonly id: Extract<ActionId, "beautify" | "minify">;
  readonly label: string;
  readonly Icon: typeof WandSparkles;
}[] = [
  { id: "beautify", label: "Beautify", Icon: WandSparkles },
  { id: "minify", label: "Minify", Icon: Shrink },
];

const SHORTCUT_HINT = "Ctrl+Enter (\u2318+Enter on a Mac)";

const BUTTON_CLASS =
  "flex min-h-11 w-full items-center gap-2 rounded-[6px] border px-3 text-xs font-extrabold transition-colors";

const buttonClass = (enabled: boolean): string =>
  cn(
    BUTTON_CLASS,
    "border-line bg-white",
    enabled ? "hover:bg-paper" : "pointer-events-none opacity-50",
  );

/** A button that says why it is off, or else which keys also press it. */
function Action({
  reason,
  hint,
  className,
  children,
}: {
  readonly reason: string;
  readonly hint: string;
  readonly className?: string;
  readonly children: ReactNode;
}): ReactNode {
  return reason === "" ? (
    <Tooltip content={hint}>{children}</Tooltip>
  ) : (
    <DisabledReason reason={reason} {...(className && { className })}>
      {children}
    </DisabledReason>
  );
}

export function ActionDock({
  state,
  onBeautify,
  onMinify,
  onConvertToYaml,
  onConvertToXml,
  onConvertToCsv,
  onRepair,
  repairButtonRef,
  isRepaired = false,
}: ActionDockProps): ReactNode {
  const repair = getActionEligibility(state, "repair-json");
  const isNextStep = repair.enabled && !isRepaired;
  // The shortcut belongs to one button: Repair when it can run, else Beautify.
  const main = repair.enabled ? "repair-json" : "beautify";
  const conversions = [
    { format: "YAML", id: "convert", run: onConvertToYaml },
    { format: "XML", id: "convert", run: onConvertToXml },
    { format: "CSV", id: "convert-csv", run: onConvertToCsv },
  ] as const;

  return (
    <section
      aria-labelledby="actions-title"
      className="flex flex-col overflow-hidden rounded-[8px] border border-line bg-white/45 lg:h-full lg:min-h-0"
    >
      <div className="border-b border-line px-3 py-2 text-center">
        <h2 id="actions-title" className="text-sm font-extrabold">
          Actions
        </h2>
        <p className="text-xs font-semibold text-muted">
          {getStateLabel(state, isRepaired)}
        </p>
      </div>

      <div className="flex flex-col gap-2 p-3 lg:min-h-0 lg:overflow-auto">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
          {FORMAT_ACTIONS.map(({ id, label, Icon }) => {
            const { enabled, reason } = getActionEligibility(state, id);
            return (
              <Action key={id} reason={reason} hint={main === id ? SHORTCUT_HINT : ""}>
                <button
                  type="button"
                  disabled={!enabled}
                  onClick={id === "beautify" ? onBeautify : onMinify}
                  aria-keyshortcuts={
                    main === id ? "Control+Enter Meta+Enter" : undefined
                  }
                  className={buttonClass(enabled)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </button>
              </Action>
            );
          })}
        </div>

        <div role="group" aria-labelledby="convert-title">
          <p id="convert-title" className="mb-1 text-xs font-semibold text-muted">
            Convert to
          </p>
          <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-1">
            {conversions.map(({ format, id, run }) => {
              const { enabled, reason } = getActionEligibility(state, id);

              return (
                <DisabledReason key={format} reason={reason} className="w-full">
                  <button
                    type="button"
                    disabled={!enabled}
                    onClick={run}
                    aria-label={`Convert to ${format}`}
                    className={cn(buttonClass(enabled), "justify-center lg:min-h-8")}
                  >
                    {format}
                  </button>
                </DisabledReason>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-auto border-t border-line p-3">
        <Action reason={repair.reason} hint={SHORTCUT_HINT} className="w-full">
          <button
            ref={repairButtonRef}
            type="button"
            disabled={!repair.enabled}
            onClick={onRepair}
            aria-keyshortcuts={
              main === "repair-json" ? "Control+Enter Meta+Enter" : undefined
            }
            className={cn(
              BUTTON_CLASS,
              "lg:min-h-[54px] lg:justify-center lg:gap-1.5 lg:px-1",
              isNextStep
                ? "border-red-accent bg-red-accent text-white hover:brightness-110"
                : "border-line bg-white",
              !repair.enabled && "pointer-events-none text-muted",
            )}
          >
            <Hammer size={16} aria-hidden="true" />
            Repair JSON
          </button>
        </Action>
      </div>
    </section>
  );
}
