/** Speed limits: run alone, after the other tests. */
import { describe, expect, it } from "vitest";

import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { generateSmallObjectArray } from "../fixtures/createLargeJson";

const load = (text: string) =>
  handleWorkerRequest(createInitialWorkerState(), {
    id: "set",
    kind: "set-source",
    source: { revision: 1, text },
  });

describe("exact Beautify and Minify through the worker", () => {
  it("beautifies a 10 MB array of small objects within 5 seconds", () => {
    const fixture = generateSmallObjectArray(10 * 1024 * 1024);
    const { state } = load(fixture.text);

    const start = performance.now();
    const response = handleWorkerRequest(state, {
      id: "beautify",
      kind: "format",
      operation: "beautify",
      revision: 1,
    }).response;
    const elapsed = performance.now() - start;

    expect(response.kind).toBe("format-complete");
    console.log(
      `10 MB Beautify in worker: ${String(Math.round(elapsed))} ms, input ${String(fixture.byteSize)} B, output ${String(response.kind === "format-complete" ? response.result.text.length : 0)} B`,
    );
    expect(elapsed).toBeLessThanOrEqual(5000);
  }, 60_000);
});
