import { Fragment, useMemo, type ReactNode } from "react";
import type { SyntaxEdit } from "../../domain/repair";
import { positionsAt } from "../../lib/position";
import {
  buildDiff,
  showWhitespace,
  sortEdits,
  type DiffPart,
  type DiffSegment,
} from "./diffParts";

const LISTED_CHANGES = 20;
const LISTED_TEXT_LENGTH = 20;
const MARK = "bg-red-accent/15 text-red-accent";

export function Segment({ segment }: { readonly segment: DiffSegment }): ReactNode {
  switch (segment.kind) {
    case "text":
      return segment.text;
    case "del":
      return <del className={`${MARK} line-through`}>{segment.text}</del>;
    case "ins":
      return <ins className={`${MARK} underline decoration-2`}>{segment.text}</ins>;
    default:
      return (
        <span className="relative inline-block h-[1.2em] w-0.5 bg-red-accent align-text-bottom">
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

/** A symbol for one of these says little in a sentence. */
const CHARACTER_NAMES: Readonly<Record<string, string>> = {
  " ": "a space",
  "\u00a0": "a non-breaking space",
  "\ufeff": "a byte order mark",
};

const clip = (text: string): ReactNode => {
  const name = CHARACTER_NAMES[text];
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

/** Original and proposed text around every change, and the changes in words. */
export function RepairDiff({
  input,
  edits,
}: {
  readonly input: string;
  readonly edits: readonly SyntaxEdit[];
}): ReactNode {
  const { diff, listed } = useMemo(() => {
    const first = sortEdits(edits).slice(0, LISTED_CHANGES);
    const positions = positionsAt(
      input,
      first.map((edit) => edit.startOffset),
    );
    return {
      diff: buildDiff(input, edits),
      listed: first.map((edit, index) => ({ edit, position: positions[index] })),
    };
  }, [input, edits]);

  return (
    <div>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <Pane title="Original input" side="original" parts={diff.parts} />
        <Pane title="Proposed result" side="result" parts={diff.parts} />
      </div>
      {diff.hiddenChanges > 0 && (
        <p className="mt-2 text-xs font-semibold">
          {`${String(diff.hiddenChanges)} more change${diff.hiddenChanges === 1 ? " is" : "s are"} not shown. Accept applies all of them.`}
        </p>
      )}
      <p className="mt-3 text-xs font-semibold">
        {`${String(edits.length)} syntax change${edits.length === 1 ? "" : "s"}`}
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
