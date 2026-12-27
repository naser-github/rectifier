import { describe, expect, it } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { brokenJsonCases } from "../fixtures/broken-json-cases";

/** The button state the user gets: the worker's answer for a new source. */
const isEnabled = (text: string): boolean => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "broken-json",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  return response.eligibility.isEligible;
};

describe("the 60 broken JSON cases", () => {
  it("has every case once, in order", () => {
    expect(brokenJsonCases.map((row) => row.id)).toEqual(
      Array.from({ length: 60 }, (_, index) => index + 1),
    );
    expect(new Set(brokenJsonCases.map((row) => row.input)).size).toBe(60);
  });

  it("has the expected number of each outcome", () => {
    const count = (outcome: string): number =>
      brokenJsonCases.filter((row) => row.outcome === outcome).length;

    expect({ safe: count("safe"), manual: count("manual") }).toEqual({
      safe: 11,
      manual: 49,
    });
  });

  it.each(brokenJsonCases)("$id. $name", (row) => {
    const analysis = analyzeJsonRepair(row.input);

    expect({
      enabled: isEnabled(row.input),
      outcome: analysis.kind,
      repaired: analysis.kind === "safe" ? analysis.candidate.repairedText : undefined,
    }).toEqual({
      enabled: row.enabled,
      outcome: row.outcome,
      repaired: row.outcome === "safe" ? row.repaired : undefined,
    });
  });
});
