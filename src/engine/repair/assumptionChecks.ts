/**
 * One check for each assumption that a likely repair may make. It belongs to the
 * verifier, so it reads the original with nothing that the search uses.
 *
 * To add an assumption: add its kind to `RepairAssumptionKind`, its check here, its
 * search to `likelyReadings.ts`, and its forged repairs to
 * `likelyVerifier.test.ts`. Until it has a check, every repair with it is rejected.
 */
import type { RepairAssumptionKind } from "../../domain/repair";
import type { AssumedPart, TextRange } from "./sourceReader";

/**
 * Says from the original alone what the range means under this assumption, and
 * exactly what must be written there. Null when the assumption does not fit. The
 * verifier has proved that a new piece starts at the start of the range. The check
 * has to prove where it ends.
 */
export type AssumptionCheck = (
  originalText: string,
  range: TextRange,
) => Pick<AssumedPart, "kind" | "written"> | null;

export const ASSUMPTION_CHECKS: Readonly<
  Partial<Record<RepairAssumptionKind, AssumptionCheck>>
> = {};
