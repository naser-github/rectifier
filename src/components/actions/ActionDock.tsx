import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ArrowLeftRight,
  ChevronRight,
  Hammer,
  Shrink,
  WandSparkles,
} from "lucide-react";
import { DisabledReason } from "../ui/DisabledReason";
import { cn } from "../../lib/cn";
import { getActionEligibility, type ActionId } from "../../state/actionEligibility";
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
}

const TOP_ACTIONS: {
  readonly id: Extract<ActionId, "beautify" | "minify" | "convert">;
  readonly label: string;
  readonly Icon: typeof WandSparkles;
}[] = [
  { id: "beautify", label: "Beautify", Icon: WandSparkles },
  { id: "minify", label: "Minify", Icon: Shrink },
  { id: "convert", label: "Convert", Icon: ArrowLeftRight },
];

export function ActionDock({
  state,
  onBeautify,
  onMinify,
  onConvertToYaml,
  onConvertToXml,
  onConvertToCsv,
  onRepair,
  repairButtonRef,
}: ActionDockProps): ReactNode {
  const [convertOpen, setConvertOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const convertRef = useRef<HTMLButtonElement>(null);

  // The menu never offers a conversion that Convert itself refuses.
  if (convertOpen && !getActionEligibility(state, "convert").enabled) {
    setConvertOpen(false);
  }

  // On phones the menu opens low on the page.
  useEffect(() => {
    const menu = menuRef.current;
    // jsdom has no scrolling.
    if (convertOpen && typeof menu?.scrollIntoView === "function") {
      menu.scrollIntoView({ block: "nearest" });
    }
  }, [convertOpen]);

  // On the document, because a click does not focus a button in every browser.
  useEffect(() => {
    if (!convertOpen) return;
    const closeOnEscape = (event: KeyboardEvent): void => {
      const { target } = event;
      const isOurs =
        target === document.body ||
        (target instanceof Node && sectionRef.current?.contains(target) === true);
      if (event.key !== "Escape" || !isOurs) return;
      setConvertOpen(false);
      convertRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [convertOpen]);

  return (
    <section
      ref={sectionRef}
      aria-labelledby="actions-title"
      className="flex flex-col overflow-hidden rounded-[8px] border border-line bg-white/45 lg:h-full lg:min-h-0 lg:overflow-visible"
    >
      <div className="border-b border-line px-3 py-3 text-center">
        <h2 id="actions-title" className="text-sm font-extrabold">
          Actions
        </h2>
      </div>
      {/* The menu floats below the actions, so it takes no room from them. */}
      <div className="lg:relative lg:flex lg:min-h-0 lg:flex-col">
        <div className="grid grid-cols-2 gap-2 p-3 lg:flex lg:min-h-0 lg:flex-col lg:overflow-auto">
          {TOP_ACTIONS.map(({ id, label, Icon }) => {
            const { enabled, reason } = getActionEligibility(state, id);

            return (
              <DisabledReason key={id} reason={reason}>
                <button
                  type="button"
                  ref={id === "convert" ? convertRef : undefined}
                  aria-expanded={id === "convert" ? convertOpen : undefined}
                  disabled={!enabled}
                  onClick={
                    id === "beautify"
                      ? onBeautify
                      : id === "minify"
                        ? onMinify
                        : () => {
                            setConvertOpen(true);
                          }
                  }
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-[6px] border px-3 text-xs font-extrabold transition-colors",
                    enabled
                      ? "border-line bg-white hover:bg-paper"
                      : "pointer-events-none border-line bg-white opacity-50",
                  )}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label}
                  {id === "convert" && (
                    <ChevronRight size={14} aria-hidden="true" className="ml-auto" />
                  )}
                </button>
              </DisabledReason>
            );
          })}
        </div>

        {convertOpen && (
          <div
            ref={menuRef}
            className="border-t border-line p-3 lg:absolute lg:inset-x-0 lg:top-full lg:z-20 lg:rounded-[8px] lg:border lg:bg-white lg:p-2 lg:shadow-lg"
          >
            <div className="mb-2 text-[11px] font-semibold text-muted">Convert to:</div>
            <div className="flex flex-col gap-1.5">
              {(["yaml", "xml", "csv"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    if (fmt === "yaml") onConvertToYaml();
                    else if (fmt === "xml") onConvertToXml();
                    else onConvertToCsv();
                    setConvertOpen(false);
                    convertRef.current?.focus();
                  }}
                  className="min-h-10 w-full rounded-sm border border-line bg-white px-3 py-1.5 text-left text-xs font-extrabold hover:bg-paper lg:min-h-8 lg:px-2 lg:text-[11px]"
                >
                  Convert to {fmt.toUpperCase()}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setConvertOpen(false);
                  convertRef.current?.focus();
                }}
                className="min-h-10 w-full rounded-sm border border-line bg-white px-3 py-1.5 text-left text-xs text-muted hover:bg-paper lg:min-h-8"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-auto border-t border-line px-3 pt-2 pb-3">
        {(() => {
          const { enabled, reason } = getActionEligibility(state, "repair-json");
          return (
            <DisabledReason reason={reason} className="w-full">
              <button
                ref={repairButtonRef}
                type="button"
                disabled={!enabled}
                onClick={onRepair}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2 rounded-[6px] border px-3 text-xs font-extrabold transition-colors lg:min-h-[54px] lg:justify-center lg:gap-1.5 lg:px-1",
                  enabled
                    ? "border-red-accent bg-red-accent text-white hover:brightness-110"
                    : "pointer-events-none border-red-accent bg-red-accent text-white opacity-40",
                )}
              >
                <Hammer size={16} aria-hidden="true" />
                Repair JSON
              </button>
            </DisabledReason>
          );
        })()}
      </div>

      <div className="border-t border-line px-3 py-2 text-center">
        <p className="text-[11px] font-semibold text-muted">
          Validation runs automatically
        </p>
      </div>
    </section>
  );
}
