import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  RepairAssumption,
  RepairAssumptionKind,
  RepairCandidate,
} from "../../domain/repair";
import { cn } from "../../lib/cn";
import { pageAt } from "../../lib/paging";
import { positionsAt } from "../../lib/position";
import { Button } from "../ui/Button";
import { PageButtons } from "../ui/PageButtons";
import { showHidden, textAfter } from "./assumptionParts";
import { CHARACTER_NAMES } from "./diffParts";

const ASSUMPTION_TEXTS: Readonly<Record<RepairAssumptionKind, string>> = {
  comment: "This comment is not data. It is removed.",
  "documents-to-array": "These documents belong in one list.",
  "line-break-in-text": "Every line break in this text belongs to it.",
  "missing-line-quote":
    "This text ends at the end of its line. A comma or spaces after it are not part of it.",
  "missing-name-quote":
    "This property name ends before the colon. Spaces before the colon are not part of it.",
  "missing-outer-braces": "These properties belong to one object.",
  "plain-property-word": "This word is text.",
  "python-word": "This word means the JSON value below.",
};

/** A value can be megabytes long. More of it is shown on request, up to its end. */
const FIRST_CHARACTERS = 2_000;
const MORE_CHARACTERS = 20_000;

function Value({
  label,
  length,
  text,
}: {
  readonly label: string;
  readonly length: number;
  readonly text: string;
}): ReactNode {
  const name = text === "" ? "nothing" : CHARACTER_NAMES.get(text);
  const visible = useMemo(() => showHidden(text.slice(0, length)), [length, text]);
  return (
    <span className="flex min-w-0 gap-2">
      <span className="w-12 shrink-0 font-semibold">{label}:</span>{" "}
      {name === undefined ? (
        <code className="min-w-0 whitespace-pre-wrap break-all font-code">
          {visible}
          {text.length > length && "…"}
        </code>
      ) : (
        <span>{name}</span>
      )}
    </span>
  );
}

interface RowProps {
  readonly after: string;
  readonly assumption: RepairAssumption;
  readonly before: string;
  readonly isShown: boolean;
  readonly number: number;
  readonly onShow: (assumption: RepairAssumption) => void;
  readonly place: string;
}

function Row({
  after,
  assumption,
  before,
  isShown,
  number,
  onShow,
  place,
}: RowProps): ReactNode {
  const id = useId();
  const rowRef = useRef<HTMLButtonElement>(null);
  const [length, setLength] = useState(FIRST_CHARACTERS);
  const hidden = Math.max(before.length, after.length) - length;
  const text = ASSUMPTION_TEXTS[assumption.kind];

  return (
    <li className="border-t border-line first:border-t-0">
      <button
        ref={rowRef}
        type="button"
        aria-label={`Assumption ${String(number)}: ${text} ${place}`}
        aria-describedby={id}
        aria-current={isShown ? "true" : undefined}
        className={cn(
          "flex min-h-10 w-full flex-col gap-1 border-l-4 px-2 py-1.5 text-left text-xs hover:bg-black/5 focus-visible:-outline-offset-2",
          isShown ? "border-red-accent" : "border-transparent",
        )}
        onClick={() => {
          onShow(assumption);
        }}
      >
        <span className="text-sm">{text}</span>
        <span className="text-muted">
          {place}
          {isShown && (
            <span className="font-semibold text-black"> · Shown in the comparison</span>
          )}
        </span>
        <span id={id} className="flex min-w-0 flex-col gap-0.5">
          <Value label="Before" length={length} text={before} />{" "}
          <Value label="After" length={length} text={after} />
        </span>
      </button>
      {hidden > 0 && (
        <Button
          className="mb-2 ml-3 min-h-10 text-xs lg:min-h-8"
          onClick={() => {
            // This button goes away with the last of the text.
            if (hidden <= MORE_CHARACTERS)
              rowRef.current?.focus({ preventScroll: true });
            setLength(length + MORE_CHARACTERS);
          }}
        >
          Show more of this text ({hidden.toLocaleString("en-US")} characters left)
        </Button>
      )}
    </li>
  );
}

interface AssumptionBoxProps {
  readonly candidate: RepairCandidate;
  /** For a control that the heading describes as well. */
  readonly headingId: string;
  readonly input: string;
  /** The assumption that the comparison shows. */
  readonly shown: RepairAssumption | undefined;
  readonly onShow: (assumption: RepairAssumption) => void;
}

/** Every assumption of a likely repair. The user must be able to check each one. */
export function AssumptionBox({
  candidate: { assumptions, edits, repairedText },
  headingId,
  input,
  shown,
  onShow,
}: AssumptionBoxProps): ReactNode {
  const [wantedPage, setWantedPage] = useState(0);
  const page = pageAt(assumptions.length, wantedPage);
  const { end, start } = page;
  const rows = useMemo(() => {
    const listed = assumptions.slice(start, end);
    const positions = positionsAt(
      input,
      listed.map(({ startOffset }) => startOffset),
    );
    return listed.map((assumption, index) => ({
      after: textAfter(input, { edits, repairedText }, assumption),
      assumption,
      before: input.slice(assumption.startOffset, assumption.endOffset),
      place: `Line ${String(positions[index]?.line)}, column ${String(positions[index]?.column)}`,
    }));
  }, [assumptions, edits, end, input, repairedText, start]);

  const place = useMemo(
    () => (shown ? positionsAt(input, [shown.startOffset])[0] : undefined),
    [input, shown],
  );

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-2 border-2 border-red-accent bg-white p-2.5 text-sm"
    >
      <p>
        <strong id={headingId} className="font-bold">
          Rectifier had to assume something.
        </strong>{" "}
        {assumptions.length === 1
          ? "Check it before you accept. Select it to see its place."
          : `Check all ${assumptions.length.toLocaleString("en-US")} assumptions before you accept. Select one to see its place.`}
      </p>
      <PageButtons
        count={assumptions.length}
        item="assumption"
        page={page}
        onSelect={setWantedPage}
      />
      <ul
        // A new page starts at its top.
        key={page.index}
        role="list"
        aria-label="Assumptions"
        // Lower on a phone, so that a row and the comparison fit on the screen.
        className="max-h-40 overflow-y-auto border border-line sm:max-h-56"
      >
        {rows.map((row, index) => (
          <Row
            key={row.assumption.startOffset}
            {...row}
            isShown={row.assumption === shown}
            number={start + index + 1}
            onShow={onShow}
          />
        ))}
      </ul>
      {/* Always there: a screen reader reads only what changes in it. */}
      <p role="status" className="min-h-4 text-xs font-semibold">
        {place &&
          `The comparison shows line ${String(place.line)}, column ${String(place.column)}.`}
      </p>
    </section>
  );
}
