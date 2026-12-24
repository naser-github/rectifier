import type { ReactNode } from "react";

/** Shown with a repair that adds closers at the end of the input. */
export function CutFileWarning(): ReactNode {
  return (
    <div role="note" className="border-2 border-red-accent bg-white p-2.5 text-sm">
      <strong className="font-bold">Check the end of your file.</strong> Warning: the
      file may have been cut off. The repair only closes it, and the last value may be
      incomplete.
    </div>
  );
}
