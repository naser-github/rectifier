import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon: ReactNode;
  readonly label: string;
  readonly tooltip?: string;
  readonly tooltipSide?: "top" | "bottom";
}

export function IconButton({
  icon,
  label,
  tooltip,
  tooltipSide,
  className,
  disabled,
  ...rest
}: IconButtonProps): ReactNode {
  const button = (
    <button
      aria-label={label}
      className={cn(
        "inline-flex size-10 items-center justify-center rounded-sm border border-line bg-white text-muted transition-colors lg:size-8",
        "hover:bg-paper hover:text-black active:bg-black/10",
        "focus-visible:outline-2 focus-visible:outline-red-accent focus-visible:outline-offset-2",
        "disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      disabled={disabled}
      {...rest}
    >
      {icon}
    </button>
  );

  if (tooltip) {
    return (
      <Tooltip content={tooltip} {...(tooltipSide && { side: tooltipSide })}>
        {button}
      </Tooltip>
    );
  }

  return button;
}
