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
import { findLikelyReadings } from "./likelyReadings";
import { findRepairLimitBreach, MAX_REPAIR_CHANGES } from "./limits";
import type { SyntaxRepairCandidate } from "./rules";
import { findRepairRule, searchSyntaxRepairs } from "./rules";

export interface LikelyRepair extends Pick<
  SyntaxRepairCandidate,
  "edits" | "summary" | "warning"
> {
  readonly assumptions: readonly RepairAssumption[];
}

/**
 * One entry for each meaning. Null is a meaning that cannot be offered. It still
 * counts, because no other meaning is the only one then.
 */
export const searchLikelyRepairs = (input: string): readonly (LikelyRepair | null)[] =>
  findLikelyReadings(input).flatMap(
    ({ assumptions, edits, label }): readonly (LikelyRepair | null)[] => {
      if (edits.length > MAX_REPAIR_CHANGES) return [null];
      const assumedText = applySyntaxEdits(input, edits);
      if (isStrictJson(assumedText)) return [{ assumptions, edits, summary: label }];
      if (findRepairLimitBreach(assumedText) !== null) return [null];

      const search = searchSyntaxRepairs(assumedText, undefined, {
        input,
        offsetOf: (offset) => toOriginalOffset(edits, offset),
      });
      if (search.kind !== "found") return search.kind === "none" ? [] : [null];

      const move = createMover(search.candidates[0]?.edits ?? []);
      return search.candidates.map((repair) => {
        const joined = joinEdits(edits, repair.edits, move);
        return joined === null || joined.length > MAX_REPAIR_CHANGES
          ? null
          : {
              assumptions,
              edits: joined,
              summary:
                search.candidates.length > 1 ? `${label}. ${repair.summary}` : label,
              ...(repair.warning !== undefined && { warning: repair.warning }),
            };
      });
    },
  );

/** Says whether a likely rule may apply, without building any candidate. */
export const findLikelyRule = (input: string): RepairAssumptionKind | null => {
  const reading = findLikelyReadings(input).find(({ edits }) => {
    if (edits.length > MAX_REPAIR_CHANGES) return false;
    const assumedText = applySyntaxEdits(input, edits);
    return (
      isStrictJson(assumedText) ||
      (findRepairLimitBreach(assumedText) === null &&
        findRepairRule(assumedText) !== null)
    );
  });
  return reading?.assumptions[0]?.kind ?? null;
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
