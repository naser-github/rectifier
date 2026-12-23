import type { ReactNode } from "react";

/** Shown with a repair that adds closers at the end of the input. */
export function CutFileWarning(): ReactNode {
  return (
    <span className="mb-3 block rounded-sm border border-red-accent p-2 text-xs font-semibold text-red-accent">
      Warning: the file may have been cut off. The repair only closes it, and the last
      value may be incomplete.
    </span>
  );
}
