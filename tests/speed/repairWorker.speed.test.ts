/** Speed limits: run alone, after the other tests. */
import { describe, expect, it } from "vitest";

import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

describe("4,000 trailing commas in the worker", () => {
  it("validates and analyses in under 500 ms each", () => {
    const text = `[${Array.from({ length: 4_000 }, () => '{"a":1,}').join(",\n")}]`;

    let start = performance.now();
    const validated = handleWorkerRequest(createInitialWorkerState(), {
      id: "1",
      kind: "set-source",
      source: { revision: 1, text },
    });
    const validationMs = performance.now() - start;

    start = performance.now();
    const analyzed = handleWorkerRequest(validated.state, {
      id: "2",
      kind: "analyze-repair",
      revision: 1,
    });
    const analysisMs = performance.now() - start;

    console.log(
      `4,000 commas: validation ${validationMs.toFixed(0)} ms, analysis ${analysisMs.toFixed(0)} ms`,
    );
    if (validated.response.kind !== "source-validated") throw new Error("validation");
    expect(validated.response.eligibility.isEligible).toBe(true);
    expect(validated.response.diagnostics.at(-1)?.position.line).toBe(4_000);
    if (
      analyzed.response.kind !== "repair-analysis-complete" ||
      analyzed.response.analysis.kind !== "safe"
    ) {
      throw new Error("analysis");
    }
    expect(analyzed.response.analysis.candidate.edits).toHaveLength(4_000);
    expect(validationMs).toBeLessThan(500);
    expect(analysisMs).toBeLessThan(500);
  }, 30_000);
});
