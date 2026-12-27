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
import type { RepairAssumption, SyntaxEdit } from "../../domain/repair";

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
}

/** Steps 9 to 11 of `docs/features/repair-rules/PLAN.md` add the readings. */
export const findLikelyReadings: (input: string) => readonly LikelyReading[] = () => [];
