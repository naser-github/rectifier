import { describe, expect, it, vi } from "vitest";

import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

vi.mock("../../src/worker/diagnostics", () => {
  const overflow = () => {
    throw new RangeError("Maximum call stack size exceeded");
  };
  return { checkSource: overflow, parseDiagnostics: overflow };
});

const result = { action: "beautify", format: "json", revision: 1, text: "1" } as const;

describe("worker exceptions", () => {
  it.each([
    { id: "job-1", kind: "set-source", source: { revision: 1, text: "1" } },
    { id: "job-2", kind: "validate-result", result },
  ] as const)("answers $kind with failed", (request) => {
    const state = createInitialWorkerState();

    const step = handleWorkerRequest(state, request);

    expect(step.response).toEqual({
      id: request.id,
      kind: "failed",
      message: "This request could not be completed. Try again.",
    });
    expect(step.state).toBe(state);
  });
});
