/**
 * What Repair JSON can do with an input, found without building any candidate. The
 * button and the error list both need it, and finding it takes seconds for 10 MB, so
 * each part is found once, when it is first needed.
 */
import type { RepairAssumptionKind } from "../../domain/repair";
import type { AssumedInput } from "./likelySearch";
import { assumesOnlyOuterPair, findAssumedInput } from "./likelySearch";
import type { RepairLimitBreach } from "./limits";
import { findRepairLimitBreach } from "./limits";
import type { SyntaxRepairRuleId } from "./rules";
import { canReadAsItIs, outlineRepair } from "./rules";

export type RepairVerdict =
  | { readonly kind: "safe"; readonly ruleId: SyntaxRepairRuleId }
  /** The input as it is has no meaning, but with an assumption it has one. */
  | {
      readonly kind: "likely";
      readonly ruleId: RepairAssumptionKind;
      readonly assumed: AssumedInput;
    }
  /** A meaning cannot be offered, so that no other one is certain to be the only one. */
  | { readonly kind: "blocked" }
  | { readonly kind: "none" };

export interface RepairOutlook {
  readonly breach: () => RepairLimitBreach | null;
  readonly verdict: () => RepairVerdict;
}

const once = <T>(find: () => T): (() => T) => {
  let found: { readonly value: T } | null = null;
  return () => (found ??= { value: find() }).value;
};

export const createRepairOutlook = (input: string): RepairOutlook => {
  const breach = once(() => findRepairLimitBreach(input));
  return { breach, verdict: once(() => judge(input, breach() !== null)) };
};

const judge = (input: string, isOverLimit: boolean): RepairVerdict => {
  // One text without its closing quote turns all that follows inside out, and then the
  // input seems to have a million errors. A likely repair may still take it. When the
  // input can be read as it is, the errors are real.
  if (isOverLimit && canReadAsItIs(input)) return { kind: "none" };

  const assumed = findAssumedInput(input);
  if (assumed === "blocked") return { kind: "blocked" };
  const hasNoOutline =
    isOverLimit ||
    (assumed !== null && assumesOnlyOuterPair(assumed.reading.assumptions));
  const outline = hasNoOutline ? null : outlineRepair(input);
  if (outline?.kind === "repairable" && outline.ruleId !== null) {
    return { kind: "safe", ruleId: outline.ruleId };
  }
  const ruleId = assumed?.reading.assumptions[0]?.kind;
  if (assumed === null || ruleId === undefined) return { kind: "none" };
  return outline === null ? { assumed, kind: "likely", ruleId } : { kind: "blocked" };
};
