/**
 * Completes each likely reading of an input to a repair. It writes what the reading
 * assumes, runs the search for safe repairs on that text, and gives all edits with
 * their places in the original.
 */
import type {
  RepairAssumption,
  RepairAssumptionKind,
  SyntaxEdit,
} from "../../domain/repair";
import { isStrictJson } from "../json/strictJson";
import { applySyntaxEdits } from "./applyCandidate";
import type { LikelyReading } from "./likelyReadings";
import { findLikelyReadings } from "./likelyReadings";
import type { OuterStructure } from "./outerStructure";
import { findOuterStructure, writeOuterStructure } from "./outerStructure";
import { findRepairLimitBreach, MAX_REPAIR_CHANGES } from "./limits";
import { findCodeFence } from "./looseForms";
import type { SyntaxRepairCandidate } from "./rules";
import { outlineRepair, searchSyntaxRepairs } from "./rules";

export interface LikelyRepair extends Pick<
  SyntaxRepairCandidate,
  "edits" | "summary" | "warning"
> {
  readonly assumptions: readonly RepairAssumption[];
}

/** The input as the reading assumes it, or null when that cannot be repaired. */
const applyReading = (input: string, { edits }: LikelyReading): string | null => {
  if (edits.length > MAX_REPAIR_CHANGES) return null;
  const assumedText = applySyntaxEdits(input, edits);
  // Without the comment around them, lines of Markdown would look like a fence.
  const isNewFence =
    findCodeFence(input).openStart < 0 && findCodeFence(assumedText).openStart >= 0;
  return isNewFence ? null : assumedText;
};

const isOuterKind = (kind: RepairAssumptionKind): boolean =>
  kind === "documents-to-array" || kind === "missing-outer-braces";

/**
 * Whether a list or braces around the input as it is are all that a repair assumes.
 * Then its values or properties stand side by side, each with all of its closers. Such
 * an input has no meaning as it is, and nobody has to look for one, which takes
 * seconds for 10 MB.
 */
export const assumesOnlyOuterPair = (
  assumptions: readonly RepairAssumption[],
): boolean => {
  const [first] = assumptions;
  return first !== undefined && assumptions.length === 1 && isOuterKind(first.kind);
};

/**
 * A comment may hide a closer, so none is added beside one. Without a closer inside,
 * nothing says where a document or a property ends.
 */
const canAddClosers = ({ assumptions }: LikelyReading): boolean =>
  !assumptions.some(({ kind }) => kind === "comment" || isOuterKind(kind));

const OUTER_LABELS = {
  "documents-to-array": "Put the documents into one list",
  "missing-outer-braces": "Add the outer braces",
} as const;

/** Adds the outer list or braces to a reading. The structure is of its assumed text. */
const wrapReading = (
  reading: LikelyReading,
  structure: OuterStructure,
): LikelyReading => {
  const { assumptions, edits, isRefused, label } = reading;
  const { endOffset, kind } = structure;
  const outerEdits = writeOuterStructure(structure);
  const joined = joinEdits(edits, outerEdits, createMover(outerEdits));
  const startOffset = toOriginalOffset(edits, structure.startOffset);
  const mayBeOffered =
    joined !== null &&
    isRefused !== true &&
    !structure.isRefused &&
    canAddClosers(reading) &&
    // The first name must stand in the input as it is.
    (kind !== "missing-outer-braces" ||
      !assumptions.some((assumption) => assumption.startOffset === startOffset));

  return {
    assumptions: [
      { endOffset: toOriginalOffset(edits, endOffset), kind, startOffset },
      ...assumptions,
    ],
    edits: joined ?? edits,
    ...(!mayBeOffered && { isRefused: true }),
    label: label === "" ? OUTER_LABELS[kind] : label,
  };
};

interface AppliedReading {
  readonly reading: LikelyReading;
  /** Null when no repair can start from it. */
  readonly assumedText: string | null;
}

/**
 * Every reading with something assumed, one at a time, because the texts can be large.
 * What may stand around all values depends on where the texts end.
 */
const applyReadings = function* (
  input: string,
  readings: readonly LikelyReading[],
): Generator<AppliedReading> {
  for (const reading of readings) {
    const assumedText = applyReading(input, reading);
    const structure = assumedText === null ? null : findOuterStructure(assumedText);
    if (structure === "in-doubt") {
      yield { assumedText, reading: { ...reading, isRefused: true } };
    } else if (structure !== null) {
      const wrapped = wrapReading(reading, structure);
      yield { assumedText: applyReading(input, wrapped), reading: wrapped };
      // Without an assumption it is the input as it is, which the safe search reads.
    } else if (reading.assumptions.length > 0) yield { assumedText, reading };
  }
};

const addsCloser = ({ replacement }: SyntaxEdit): boolean =>
  replacement.includes("}") || replacement.includes("]");

/**
 * One entry for each meaning. Null is a meaning that cannot be offered. It still
 * counts, because no other meaning is the only one then.
 */
export const searchLikelyRepairs = (
  input: string,
): readonly (LikelyRepair | null)[] => {
  const readings = findLikelyReadings(input);
  if (readings === "too-many") return [null];

  const repairs: (LikelyRepair | null)[] = [];
  for (const applied of applyReadings(input, readings)) {
    for (const repair of completeReading(input, applied)) repairs.push(repair);
  }
  return repairs;
};

const completeReading = (
  input: string,
  { assumedText, reading }: AppliedReading,
): readonly (LikelyRepair | null)[] => {
  const { assumptions, edits, isRefused, label } = reading;
  if (assumedText === null) return [null];
  const unclearTexts = findUnclearTexts(input, reading);
  // An unclear text can stand in strict JSON as well.
  if (unclearTexts.length === 0 && isStrictJson(assumedText)) {
    return isRefused ? [null] : [{ assumptions, edits, summary: label }];
  }
  if (findRepairLimitBreach(assumedText, edits.length) !== null) return [null];

  const search = isRefused
    ? null
    : searchSyntaxRepairs(
        assumedText,
        undefined,
        { input, offsetOf: (offset) => toOriginalOffset(edits, offset) },
        unclearTexts,
      );
  if (search?.kind === "too-many") return [null];
  if (search?.kind !== "found") {
    return outlineRepair(assumedText, unclearTexts) === null ? [] : [null];
  }
  // Nothing had to be repaired, so it is strict JSON.
  if (search.candidates.length === 0) return [{ assumptions, edits, summary: label }];

  const mayAddClosers = canAddClosers(reading);
  const move = createMover(search.candidates[0]?.edits ?? []);
  return search.candidates.map((repair) => {
    if (!mayAddClosers && repair.edits.some(addsCloser)) return null;
    const joined = joinEdits(edits, repair.edits, move);
    return joined === null || joined.length > MAX_REPAIR_CHANGES
      ? null
      : {
          assumptions,
          edits: joined,
          summary: search.candidates.length > 1 ? `${label}. ${repair.summary}` : label,
          ...(repair.warning !== undefined && { warning: repair.warning }),
        };
  });
};

/** A reading that can be repaired, and the input as it assumes it. */
export interface AssumedInput {
  readonly reading: LikelyReading;
  readonly assumedText: string;
  /** Nothing is left to repair in the assumed text. */
  readonly isStrictJson: boolean;
}

/**
 * The first reading that a repair may exist for, without building one. "blocked" when
 * some reading has a meaning that cannot be offered: the analysis then offers none.
 */
export const findAssumedInput = (input: string): AssumedInput | "blocked" | null => {
  const readings = findLikelyReadings(input);
  if (readings === "too-many") return "blocked";

  let first: AssumedInput | null = null;
  for (const { assumedText, reading } of applyReadings(input, readings)) {
    if (assumedText === null) return "blocked";
    const unclearTexts = findUnclearTexts(input, reading);
    const isStrict = unclearTexts.length === 0 && isStrictJson(assumedText);
    let isOffered = isStrict;
    if (!isOffered) {
      if (findRepairLimitBreach(assumedText, reading.edits.length) !== null) {
        return "blocked";
      }
      const outline = outlineRepair(assumedText, unclearTexts);
      if (outline === null) continue;
      isOffered =
        outline.kind === "repairable" &&
        (!outline.addsClosers || canAddClosers(reading));
    }
    if (!isOffered || reading.isRefused) return "blocked";
    first ??= { assumedText, isStrictJson: isStrict, reading };
  }
  return first;
};

/** A colon or an equals sign, also a full-width one, and also as an escape. */
const DIVIDES_PROPERTY = /[:=：＝]|\\u(?:003[ad]|ff1[ad])/iu;

/**
 * Where the assumed text has a text that may hold a whole property. In `"age: 5` the
 * quote may be missing in front of the colon as well. The grammar takes such a text
 * only where no property can stand. A name that ends in front of its colon is clear.
 */
const findUnclearTexts = (
  input: string,
  { assumptions, edits }: LikelyReading,
): readonly number[] => {
  const starts: number[] = [];
  let shift = 0;
  let index = 0;
  for (const { endOffset, kind, startOffset } of assumptions) {
    if (kind !== "line-break-in-text" && kind !== "missing-line-quote") continue;
    if (!DIVIDES_PROPERTY.test(input.slice(startOffset, endOffset))) continue;
    for (let edit = edits[index]; edit !== undefined; edit = edits[index]) {
      // What is inserted at the start of the text stands in front of it.
      if (edit.startOffset > startOffset) break;
      if (edit.startOffset === startOffset && edit.type !== "insert") break;
      shift += edit.replacement.length - (edit.endOffset - edit.startOffset);
      index += 1;
    }
    starts.push(startOffset + shift);
  }
  return starts;
};

const toOriginalOffset = (assumed: readonly SyntaxEdit[], offset: number): number => {
  /** How far the assumed text is ahead of the original. */
  let shift = 0;
  for (const { endOffset, replacement, startOffset } of assumed) {
    if (startOffset + shift + replacement.length > offset) break;
    shift += replacement.length - (endOffset - startOffset);
  }
  return offset - shift;
};

type Move = (edit: SyntaxEdit, index: number, shift: number) => SyntaxEdit;

/**
 * Gives an edit its place in the original. The search shares the edits that all its
 * choices have, and there can be a million, so they stay shared with the first choice.
 */
const createMover = (first: readonly SyntaxEdit[]): Move => {
  const moved: SyntaxEdit[] = [];
  return (edit, index, shift) => {
    const known = edit === first[index] ? moved[index] : undefined;
    if (known !== undefined) return known;
    const result = {
      ...edit,
      endOffset: edit.endOffset - shift,
      startOffset: edit.startOffset - shift,
    };
    if (edit === first[index]) moved[index] = result;
    return result;
  };
};

/**
 * All edits of a repair in the order of the text. The repair was found in the
 * assumed text. Null when it changes something that an assumption wrote.
 */
const joinEdits = (
  assumed: readonly SyntaxEdit[],
  repair: readonly SyntaxEdit[],
  move: Move,
): readonly SyntaxEdit[] | null => {
  const joined: SyntaxEdit[] = [];
  let index = 0;
  let shift = 0;

  for (const [place, edit] of repair.entries()) {
    let next = assumed[index];
    while (
      next !== undefined &&
      next.startOffset + shift + next.replacement.length <= edit.startOffset
    ) {
      joined.push(next);
      shift += next.replacement.length - (next.endOffset - next.startOffset);
      index += 1;
      next = assumed[index];
    }
    if (next !== undefined && edit.endOffset > next.startOffset + shift) return null;
    joined.push(move(edit, place, shift));
  }

  for (; index < assumed.length; index += 1) {
    const next = assumed[index];
    if (next !== undefined) joined.push(next);
  }
  return joined;
};
