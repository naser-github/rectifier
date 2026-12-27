/** The repair state of an error that only a likely rule takes. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as LocateErrors from "../../src/engine/repair/locateErrors";
import type { LikelyReading } from "../../src/engine/repair/likelyReadings";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { findMadeUpReadings } from "../fixtures/madeUpLikelyRules";

const rules = vi.hoisted((): { find: (input: string) => readonly LikelyReading[] } => ({
  find: () => [],
}));

vi.mock("../../src/engine/repair/likelyReadings", () => ({
  findLikelyReadings: (input: string) => rules.find(input),
}));
// The error list of a real rule says itself which errors it takes.
vi.mock("../../src/engine/repair/locateErrors", async (importOriginal) => {
  const original = await importOriginal<typeof LocateErrors>();
  return {
    ...original,
    locateJsonErrors: (input: string) =>
      original
        .locateJsonErrors(input)
        .map((error) =>
          error.problem === "python-word"
            ? { ...error, isLikely: true, isRepairable: true }
            : error,
        ),
  };
});

const validate = (text: string) => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "job",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  return {
    isEligible: response.eligibility.isEligible,
    states: response.diagnostics.map(({ repairState }) => repairState),
  };
};

beforeEach(() => {
  rules.find = findMadeUpReadings;
});

describe("an error that only a likely rule takes", () => {
  it("is likely, and a safe one beside it stays eligible", () => {
    expect(validate("[True, 1 2]")).toEqual({
      isEligible: true,
      states: ["likely", "eligible"],
    });
  });

  it("is blocked by an error that needs a manual fix", () => {
    expect(validate("[True, TRUE]")).toEqual({
      isEligible: false,
      states: ["blocked", "manual"],
    });
  });

  it("is blocked when the engine finds no reading", () => {
    rules.find = () => [];
    expect(validate("[True]")).toEqual({ isEligible: false, states: ["blocked"] });
  });
});
