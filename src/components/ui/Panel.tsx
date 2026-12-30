import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

interface PanelProps {
  readonly children: ReactNode;
  readonly title?: string;
  readonly status?: string;
  readonly actions?: ReactNode;
  readonly className?: string;
}

export function Panel({
  children,
  title,
  actions,
  status,
  className,
}: PanelProps): ReactNode {
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-[8px] border border-line bg-paper",
        className,
      )}
    >
      {(title ?? status ?? actions) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-3 py-1.5">
          {(title ?? status) && (
            <div>
              {title && <h2 className="text-[13px] font-extrabold">{title}</h2>}
              {status && (
                <p className="mt-0.5 text-xs font-semibold text-muted">{status}</p>
              )}
            </div>
          )}
          {actions && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
              {actions}
            </div>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
