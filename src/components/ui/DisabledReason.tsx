import {
  cloneElement,
  isValidElement,
  useId,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

interface DisabledReasonProps {
  readonly children: ReactNode;
  readonly reason: string;
  readonly className?: string;
  readonly side?: "top" | "bottom";
}

/**
 * Wraps a disabled control so its disabled reason is visible on focus and
 * hover. Native disabled buttons do not receive pointer or focus events, so
 * this renders a focusable span that surfaces the reason through a tooltip.
 *
 * Assistive technology gets one button, not two: the child is hidden from it and
 * only names the wrapper.
 *
 * When `reason` is empty the children render without a wrapper — use this for
 * enabled controls that need no explanation.
 */
export function DisabledReason({
  children,
  reason,
  className,
  side,
}: DisabledReasonProps): ReactNode {
  const childId = useId();

  if (!reason) {
    return <>{children}</>;
  }

  const control = isValidElement<HTMLAttributes<HTMLElement>>(children)
    ? cloneElement(children, { id: childId, "aria-hidden": true })
    : children;

  return (
    <Tooltip content={reason} {...(side && { side })}>
      <span
        tabIndex={0}
        role="button"
        aria-disabled="true"
        aria-labelledby={isValidElement(children) ? childId : undefined}
        className={cn(
          "inline-flex focus-visible:outline-2 focus-visible:outline-red-accent focus-visible:outline-offset-2",
          className,
        )}
      >
        {control}
      </span>
    </Tooltip>
  );
}
