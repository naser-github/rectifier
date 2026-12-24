import { X } from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/cn";
import { IconButton } from "./IconButton";

interface DialogProps {
  readonly children: ReactNode;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly description?: string;
  readonly actions?: ReactNode;
  readonly size?: "default" | "wide";
}

const TABBABLE =
  'button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab inside the panel by wrapping at both ends. */
const wrapFocus = (panel: HTMLElement, event: KeyboardEvent): void => {
  const tabbable = [...panel.querySelectorAll<HTMLElement>(TABBABLE)];
  const active = document.activeElement;
  const isAhead = (element: HTMLElement): boolean =>
    active !== null &&
    panel.contains(active) &&
    active !== panel &&
    element !== active &&
    (active.compareDocumentPosition(element) &
      (event.shiftKey
        ? Node.DOCUMENT_POSITION_PRECEDING
        : Node.DOCUMENT_POSITION_FOLLOWING)) !==
      0;

  if (tabbable.some(isAhead)) return;
  event.preventDefault();
  tabbable.at(event.shiftKey ? -1 : 0)?.focus();
};

export function Dialog(props: DialogProps): ReactNode {
  return props.open ? <OpenDialog {...props} /> : null;
}

function OpenDialog({
  children,
  onClose,
  title,
  description,
  actions,
  size = "default",
}: DialogProps): ReactNode {
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  // The portal's own element, so that everything else in the body can be inert.
  const [host] = useState(() => document.createElement("div"));

  useEffect(() => {
    document.body.append(host);
    const others = [...document.body.children].filter(
      (element) => element !== host && !element.hasAttribute("inert"),
    );
    others.forEach((element) => {
      element.setAttribute("inert", "");
    });
    document.body.style.overflow = "hidden";
    (headingRef.current ?? panelRef.current)?.focus();

    return () => {
      others.forEach((element) => {
        element.removeAttribute("inert");
      });
      document.body.style.overflow = "";
      host.remove();
    };
  }, [host]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "Tab" && panelRef.current !== null) {
        wrapFocus(panelRef.current, event);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const handleOverlayClick = (event: MouseEvent): void => {
    if (event.target === overlayRef.current) {
      onClose();
    }
  };

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title === undefined ? undefined : titleId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[color-mix(in_srgb,var(--color-black)_60%,transparent)] p-4"
      onClick={handleOverlayClick}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "flex max-h-[90vh] w-full flex-col overflow-hidden rounded-md border-2 border-black bg-paper",
          size === "wide" ? "max-w-3xl" : "max-w-lg",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {title !== undefined && (
              <h2
                id={titleId}
                ref={headingRef}
                tabIndex={-1}
                className="text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-accent"
              >
                {title}
              </h2>
            )}
            {description !== undefined && (
              <p id={descriptionId} className="text-xs text-muted">
                {description}
              </p>
            )}
          </div>
          <IconButton
            icon={<X size={18} aria-hidden="true" />}
            label="Close"
            tooltip="Close"
            onClick={onClose}
            className="size-10 shrink-0"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {actions !== undefined && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 [&_button]:min-h-10">
            {actions}
          </div>
        )}
      </div>
    </div>,
    host,
  );
}
