import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import type { RepairAssumption, SyntaxEdit } from "../../domain/repair";
import { cn } from "../../lib/cn";
import { positionsAt } from "../../lib/position";
import { isEditOf } from "./assumptionParts";
import {
  buildDiff,
  PANE_LIMITS,
  CHARACTER_NAMES,
  showWhitespace,
  sortEdits,
  type DiffPart,
  type DiffSegment,
} from "./diffParts";

const LISTED_CHANGES = 20;
const LISTED_TEXT_LENGTH = 20;
const MARK = "bg-red-accent/15 text-red-accent";
const FOCUS_MARK = "ring-2 ring-black";

export function Segment({ segment }: { readonly segment: DiffSegment }): ReactNode {
  // The marks of the place that the user asked for.
  const focus = segment.isFocused === true ? { "data-focused": "" } : {};
  const focusMark = segment.isFocused === true && FOCUS_MARK;
  switch (segment.kind) {
    case "text":
      return segment.text;
    case "del":
      return (
        <del {...focus} className={cn(MARK, "line-through", focusMark)}>
          {segment.text}
        </del>
      );
    case "ins":
      return (
        <ins {...focus} className={cn(MARK, "underline decoration-2", focusMark)}>
          {segment.text}
        </ins>
      );
    default:
      return (
        <span
          {...focus}
          className={cn(
            "relative inline-block h-[1.2em] w-0.5 bg-red-accent align-text-bottom",
            focusMark,
          )}
        >
          <span className="sr-only">
            {segment.kind === "insert-here" ? "insert here" : "removed here"}
          </span>
        </span>
      );
  }
}

function Pane({
  title,
  side,
  parts,
}: {
  readonly title: string;
  readonly side: "original" | "result";
  readonly parts: readonly DiffPart[];
}): ReactNode {
  return (
    <div className="min-w-0 rounded-sm border border-line bg-white">
      <div className="border-b border-line px-2.5 py-1.5 text-xs font-semibold">
        {title}
      </div>
      {/* Focusable, so the keyboard can scroll it. */}
      <div
        role="group"
        aria-label={title}
        tabIndex={0}
        className="max-h-64 overflow-auto whitespace-pre-wrap break-all p-2.5 font-code text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-red-accent"
      >
        {parts.map((part, index) =>
          part.kind === "gap" ? (
            <div key={index} data-gap="" className="font-sans text-muted">
              {part.label}
            </div>
          ) : (
            <Fragment key={index}>
              {part[side].map((segment, position) => (
                <Segment key={position} segment={segment} />
              ))}
            </Fragment>
          ),
        )}
      </div>
    </div>
  );
}

const clip = (text: string): ReactNode => {
  const name = CHARACTER_NAMES.get(text);
  if (name !== undefined) return name;
  const shown = showWhitespace(text.slice(0, LISTED_TEXT_LENGTH)).replaceAll("\n", "");
  return (
    <code className="font-code">
      {text.length > LISTED_TEXT_LENGTH ? `${shown}…` : shown}
    </code>
  );
};

const describeEdit = (input: string, edit: SyntaxEdit): ReactNode => {
  const removed = input.slice(edit.startOffset, edit.endOffset);
  if (removed === "") return <>Added {clip(edit.replacement)}</>;
  if (edit.replacement === "") return <>Removed {clip(removed)}</>;
  return (
    <>
      Replaced {clip(removed)} with {clip(edit.replacement)}
    </>
  );
};

const findMark = (pane: Element) => pane.querySelector("[data-focused]");

/** Puts the mark in the middle of its pane, and moves nothing else. */
const scrollToMark = (pane: Element): void => {
  const mark = findMark(pane)?.getBoundingClientRect();
  if (mark === undefined) return;
  const { height, top } = pane.getBoundingClientRect();
  pane.scrollTop += mark.top - top - (height - mark.height) / 2;
};

const SCROLL_MARGIN = 8;

/**
 * Scrolls the dialog down to the mark, but only as far as the assumption that the
 * user selected stays in view: it has the focus, and the next one is beside it.
 */
const scrollDialogTo = (pane: Element): void => {
  const body = pane.closest("[data-dialog-body]");
  const mark = findMark(pane)?.getBoundingClientRect();
  const row = body?.querySelector('[aria-current="true"]');
  const list = row?.closest("ul");
  if (!body || !row || !list || mark === undefined) return;
  // The row says now that it is shown, which can take one more line.
  const { bottom: rowEnd } = row.getBoundingClientRect();
  list.scrollTop += Math.max(0, rowEnd - list.getBoundingClientRect().bottom);

  const { bottom, top } = body.getBoundingClientRect();
  const wanted = mark.bottom - bottom + SCROLL_MARGIN;
  const allowed = row.getBoundingClientRect().top - top - SCROLL_MARGIN;
  body.scrollTop += Math.max(0, Math.min(wanted, allowed));
};

interface RepairDiffProps {
  readonly input: string;
  readonly edits: readonly SyntaxEdit[];
  /** The repair rests on assumptions, so its changes are more than syntax. */
  readonly isLikely?: boolean;
  /** The place to show. A new object shows it again. */
  readonly shown?: { readonly assumption: RepairAssumption } | undefined;
}

const plural = (count: number, noun: string): string =>
  `${String(count)} ${noun}${count === 1 ? "" : "s"}`;

/** Original and proposed text around every change, and the changes in words. */
export function RepairDiff({
  input,
  edits,
  isLikely = false,
  shown,
}: RepairDiffProps): ReactNode {
  const panesRef = useRef<HTMLDivElement>(null);
  const assumption = shown?.assumption;
  const { diff, listed } = useMemo(() => {
    const first = sortEdits(edits).slice(0, LISTED_CHANGES);
    const positions = positionsAt(
      input,
      first.map((edit) => edit.startOffset),
    );
    return {
      diff: buildDiff(
        input,
        edits,
        PANE_LIMITS,
        assumption && ((edit) => isEditOf(assumption, edit)),
      ),
      listed: first.map((edit, index) => ({ edit, position: positions[index] })),
    };
  }, [input, edits, assumption]);
  useEffect(() => {
    if (shown === undefined) return;
    const panes = panesRef.current?.querySelectorAll('[role="group"]') ?? [];
    for (const pane of panes) scrollToMark(pane);
    // Where the panes are stacked, the original is the one to see.
    if (panes[0]) scrollDialogTo(panes[0]);
  }, [shown]);

  return (
    <div>
      <div ref={panesRef} className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <Pane title="Original input" side="original" parts={diff.parts} />
        <Pane title="Proposed result" side="result" parts={diff.parts} />
      </div>
      {diff.hiddenChanges > 0 && (
        <p className="mt-2 text-xs font-semibold">
          {`${String(diff.hiddenChanges)} more change${diff.hiddenChanges === 1 ? " is" : "s are"} not shown. Accept applies all of them.`}
        </p>
      )}
      <p className="mt-3 text-xs font-semibold">
        {plural(edits.length, isLikely ? "change" : "syntax change")}
      </p>
      <ul className="mt-1 text-xs text-muted">
        {listed.map(({ edit, position }, index) => (
          <li key={index}>
            {describeEdit(input, edit)} at line {position?.line}, column{" "}
            {position?.column}
          </li>
        ))}
      </ul>
    </div>
  );
}
