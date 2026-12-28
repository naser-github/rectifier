/**
 * Finds the ways to read an input that rest on an assumption, such as "this text
 * ends at the end of its line". A reading holds only what it assumes. The search for
 * safe repairs then runs on the assumed text, so a missing comma beside an assumed
 * text needs no rule of its own.
 *
 * To add a likely rule: give its assumption a check in `assumptionChecks.ts`, and
 * its readings here. Rules that apply together belong in one reading. Readings
 * that exclude each other become choices.
 */
import type {
  RepairAssumption,
  RepairAssumptionKind,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../domain/repair";
import { PYTHON_WORDS } from "./looseForms";
import { createMarkReader, endOfString } from "./textBounds";
import { readText, type TextForm } from "./textChanges";
import type { TextAssumption, TextWay } from "./textReadings";
import { findTextWays } from "./textReadings";

export interface LikelyReading {
  /** At least one, in the order of the text. */
  readonly assumptions: readonly RepairAssumption[];
  /**
   * What the assumptions write, in the order of the text. Each edit carries the
   * kind of its assumption, or the kind of a change inside an assumed text.
   */
  readonly edits: readonly SyntaxEdit[];
  /** What it means, for one of several choices: `Read " 2" as text`. */
  readonly label: string;
  /** The input can have this meaning, but no repair may offer it. */
  readonly isRefused?: true;
}

/** Without any of these the tokens need not be read. */
const MAY_APPLY = /["'`#]|\/[/*]|True|False|None/u;

/** Step 11 of `docs/features/repair-rules/PLAN.md` adds more readings. */
export const findLikelyReadings = (
  input: string,
): readonly LikelyReading[] | "too-many" => {
  if (!MAY_APPLY.test(input)) return [];
  const ways = findTextWays(input);
  if (ways === "too-many") return ways;

  return ways.flatMap(({ assumptions, isRefused }, index) =>
    // Without an assumption it is the input as it is, which the safe search reads.
    assumptions.length === 0
      ? []
      : [
          {
            assumptions,
            edits: writeAssumptions(input, assumptions),
            ...(isRefused && { isRefused }),
            label:
              ways.length === 1
                ? labelAlone(input, assumptions)
                : labelAmong(input, ways, index),
          },
        ],
  );
};

const isTextKind = (kind: RepairAssumptionKind): boolean =>
  kind === "line-break-in-text" ||
  kind === "missing-line-quote" ||
  kind === "missing-name-quote";

// One list for each: a document can have a million comments.
const KINDS: Readonly<Partial<Record<SyntaxEditKind, readonly SyntaxEditKind[]>>> = {
  comment: ["comment"],
  "control-character": ["control-character"],
  "escaped-single-quote": ["escaped-single-quote"],
  "line-break-in-text": ["line-break-in-text"],
  "missing-line-quote": ["missing-line-quote"],
  "missing-name-quote": ["missing-name-quote"],
  "other-quote-delimiters": ["other-quote-delimiters"],
  "python-word": ["python-word"],
  "single-quote-delimiters": ["single-quote-delimiters"],
  "unescaped-double-quote": ["unescaped-double-quote"],
};

/** Stands for a text that no repair offers, so nobody sees what it held. */
const REFUSED_TEXT = '""';

/**
 * Every comment is a space, every `True`, `False` or `None` is the word of JSON, and
 * every assumed text is written as JSON does. Whether a word stands in the place of a
 * value is for the search that follows.
 */
const writeAssumptions = (
  input: string,
  assumptions: readonly TextAssumption[],
): SyntaxEdit[] => {
  const edits: SyntaxEdit[] = [];
  const write = (
    kind: SyntaxEditKind,
    startOffset: number,
    endOffset: number,
    replacement: string,
  ): void => {
    edits.push({
      endOffset,
      kinds: KINDS[kind] ?? [kind],
      replacement,
      startOffset,
      type: startOffset === endOffset ? "insert" : "replace",
    });
  };

  for (const { endOffset, isRefused, kind, startOffset } of assumptions) {
    if (isRefused) {
      write(kind, startOffset, endOffset, REFUSED_TEXT);
      continue;
    }
    if (kind === "comment") {
      // A space, so that `1/* x */2` never becomes one number.
      write(kind, startOffset, endOffset, " ");
      continue;
    }
    if (kind === "python-word") {
      const word = input.slice(startOffset, endOffset);
      write(kind, startOffset, endOffset, PYTHON_WORDS.get(word) ?? "");
      continue;
    }

    const quote = input.charAt(startOffset);
    const isClosed = kind === "line-break-in-text";
    const form: TextForm = isClosed ? "with-line-breaks" : "unclosed";
    const quoteKind =
      quote === "'" ? "single-quote-delimiters" : "other-quote-delimiters";
    if (quote !== '"') write(quoteKind, startOffset, startOffset + 1, '"');
    readText(input, startOffset, endOffset, write, form);
    if (!isClosed) write(kind, endOffset, endOffset, '"');
    else if (quote !== '"') write(quoteKind, endOffset - 1, endOffset, '"');
  }
  return edits;
};

/** For the only way to read the texts. */
const labelAlone = (input: string, assumptions: readonly TextAssumption[]): string => {
  const text = assumptions.find(({ kind }) => isTextKind(kind));
  if (text !== undefined) return labelText(input, text, text);
  const labels = [
    ...(assumptions.some(({ kind }) => kind === "comment")
      ? ["Remove the comments"]
      : []),
    ...(assumptions.some(({ kind }) => kind === "python-word")
      ? ["Read True, False and None as true, false and null"]
      : []),
  ];
  return labels.join(". ");
};

/**
 * Two ways part at a text that each of them ends in another place. Naming that text
 * for each other way is enough to tell them apart.
 */
const labelAmong = (input: string, ways: readonly TextWay[], index: number): string => {
  const own = ways[index]?.assumptions ?? [];
  const labels = new Map<number, string>();
  ways.forEach(({ assumptions: other }, otherIndex) => {
    if (index === otherIndex) return;
    let at = 0;
    while (at < own.length && isSameAssumption(own[at], other[at])) at += 1;
    const place = [own[at], other[at]]
      .filter((assumption) => assumption !== undefined)
      .sort((first, second) => first.startOffset - second.startOffset)[0];
    if (place === undefined || labels.has(place.startOffset)) return;
    const isOwn = own[at]?.startOffset === place.startOffset;
    labels.set(place.startOffset, labelText(input, place, isOwn ? own[at] : undefined));
  });
  return [...labels]
    .sort(([first], [second]) => first - second)
    .map(([, label]) => label)
    .join(". ");
};

const isSameAssumption = (
  first: RepairAssumption | undefined,
  second: RepairAssumption | undefined,
): boolean =>
  first?.kind === second?.kind &&
  first?.startOffset === second?.startOffset &&
  first?.endOffset === second?.endOffset;

/** `own` is undefined for the way that reads the text at this place as it stands. */
const labelText = (
  input: string,
  { startOffset }: RepairAssumption,
  own: RepairAssumption | undefined,
): string => {
  const read = (end: number): string => `Read ${showText(input, startOffset + 1, end)}`;
  switch (own?.kind) {
    case "missing-name-quote":
      return `${read(own.endOffset)} as the property name`;
    case "missing-line-quote":
      return `${read(own.endOffset)} as text that ends on its line`;
    case "line-break-in-text":
      return `${read(own.endOffset - 1)} as one text with its line breaks`;
    default: {
      const isMark = input.charAt(startOffset) === "`";
      const end = isMark
        ? createMarkReader(input)(startOffset)
        : (endOfString(input, startOffset) ?? input.length);
      return `${read(end - 1)}, with its colon, as the property name`;
    }
  }
};

const MAX_SHOWN_CHARACTERS = 40;

/** On one line, and only as much as fits in a label. */
const showText = (input: string, start: number, end: number): string => {
  // A character takes at most two places.
  const part = input.slice(start, Math.min(end, start + 2 * MAX_SHOWN_CHARACTERS + 2));
  const characters = Array.from(part);
  const shown = characters.slice(0, MAX_SHOWN_CHARACTERS).join("");
  const isCut = characters.length > MAX_SHOWN_CHARACTERS;
  return `"${shown.replaceAll("\r", "\\r").replaceAll("\n", "\\n")}${isCut ? "…" : ""}"`;
};
