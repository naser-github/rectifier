import { describe, expect, it } from "vitest";

import type { FormatOperation, WorkerResponse } from "../../src/domain/workerProtocol";
import {
  createInitialWorkerState,
  handleWorkerRequest,
  type WorkerState,
} from "../../src/worker/json.worker";
import {
  generateDeepNestedJson,
  generateSmallObjectArray,
} from "../fixtures/createLargeJson";

const load = (
  text: string,
): { readonly response: WorkerResponse; readonly state: WorkerState } =>
  handleWorkerRequest(createInitialWorkerState(), {
    id: "set",
    kind: "set-source",
    source: { revision: 1, text },
  });

const run = (state: WorkerState, operation: FormatOperation): WorkerResponse =>
  handleWorkerRequest(state, {
    id: operation,
    kind: "format",
    operation,
    revision: 1,
  }).response;

const format = (text: string, operation: FormatOperation): string => {
  const response = run(load(text).state, operation);
  if (response.kind !== "format-complete") {
    throw new Error(`expected format-complete, got ${response.kind}`);
  }
  return response.result.text;
};

describe("exact Beautify and Minify through the worker", () => {
  it.each([
    "12345678901234567890",
    "1.0",
    "1e400",
    "-0",
    '{"a":1,"a":2}',
    '{"b":1,"10":2}',
    '["\\u00e9","\\/"]',
    '{"\\u0061":1.50E+02}',
  ])("keeps the exact tokens and order of %s", (text) => {
    expect(format(text, "minify")).toBe(text);
    expect(format(` \n${format(text, "beautify")}\t\r\n`, "minify")).toBe(text);
  });

  it("changes only whitespace outside strings", () => {
    expect(
      format('{ "b" : [ 1.0 , {} , [ ] , " x " ] , "10" : null }', "beautify"),
    ).toBe('{\n  "b": [\n    1.0,\n    {},\n    [],\n    " x "\n  ],\n  "10": null\n}');
  });

  it("validates and minifies 8,000 levels", () => {
    const { text } = generateDeepNestedJson(8000);
    const loaded = load(text);

    expect(loaded.response).toMatchObject({
      kind: "source-validated",
      diagnostics: [],
    });
    const response = run(loaded.state, "minify");
    expect(response).toMatchObject({ kind: "format-complete" });
    expect(response.kind === "format-complete" && response.result.text === text).toBe(
      true,
    );
  });

  it("explains the size limit when Beautify of 8,000 levels would be too large", () => {
    const response = run(load(generateDeepNestedJson(8000).text).state, "beautify");

    expect(response).toMatchObject({
      kind: "failed",
      message:
        "Beautify would produce more than 50 MB. Use Minify, or reduce the nesting.",
    });
  });

  it("reports a syntax error in 8,000 levels without crashing", () => {
    const text = generateDeepNestedJson(8000).text.slice(0, -1);

    expect(load(text).response).toMatchObject({
      kind: "source-validated",
      diagnostics: [{ code: "json.missing-closing-delimiter" }],
    });
  });

  it("beautifies a 10 MB array of small objects within 5 seconds", () => {
    const fixture = generateSmallObjectArray(10 * 1024 * 1024);
    const { state } = load(fixture.text);

    const start = performance.now();
    const response = run(state, "beautify");
    const elapsed = performance.now() - start;

    expect(response.kind).toBe("format-complete");
    console.log(
      `10 MB Beautify in worker: ${String(Math.round(elapsed))} ms, input ${String(fixture.byteSize)} B, output ${String(response.kind === "format-complete" ? response.result.text.length : 0)} B`,
    );
    expect(elapsed).toBeLessThanOrEqual(5000);
  }, 60_000);
});
