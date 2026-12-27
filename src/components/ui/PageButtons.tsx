import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Page } from "../../lib/paging";
import { Button } from "./Button";
import { DisabledReason } from "./DisabledReason";

interface PageButtonsProps {
  readonly count: number;
  /** What the list holds, for the accessible names: "error" gives "Next errors". */
  readonly item: string;
  readonly page: Page;
  readonly onSelect: (index: number) => void;
}

/** Moves through a long list. Shows nothing for a list of one page. */
export function PageButtons({
  count,
  item,
  page: { end, index, last, start },
  onSelect,
}: PageButtonsProps): ReactNode {
  const navRef = useRef<HTMLElement>(null);
  /** The place of the button that had the focus when it was pressed. */
  const pressed = useRef<number>(undefined);

  // A button that leads nowhere any more gets a wrapper that says why, and so it is
  // a new element. The focus goes with it, instead of back to the top of the page.
  useLayoutEffect(() => {
    if (pressed.current === undefined) return;
    // The first child is the range.
    const now = navRef.current?.children[pressed.current + 1];
    if (document.activeElement === document.body && now instanceof HTMLElement) {
      now.focus();
    }
    pressed.current = undefined;
  }, [index]);

  if (last === 0) return null;

  const isFirst = index === 0 ? "Already on the first page." : "";
  const isLast = index === last ? "Already on the last page." : "";
  const buttons = [
    { reason: isFirst, target: 0, text: "First" },
    { reason: isFirst, target: index - 1, text: "Previous" },
    { reason: isLast, target: index + 1, text: "Next" },
    { reason: isLast, target: last, text: "Last" },
  ];

  return (
    <nav
      ref={navRef}
      aria-label={`${item.charAt(0).toUpperCase()}${item.slice(1)} pages`}
      className="flex flex-wrap items-center gap-2 text-xs"
    >
      <span aria-live="polite">
        {start + 1}–{end} of {count}
      </span>
      {buttons.map(({ reason, target, text }, place) => (
        <DisabledReason key={text} reason={reason}>
          <Button
            aria-label={`${text} ${item}s`}
            className="min-h-10 px-2 py-0.5 text-xs lg:min-h-8"
            disabled={reason !== ""}
            onClick={({ currentTarget }) => {
              if (currentTarget === document.activeElement) pressed.current = place;
              onSelect(target);
            }}
          >
            {text}
          </Button>
        </DisabledReason>
      ))}
    </nav>
  );
}
