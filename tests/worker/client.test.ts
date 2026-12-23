import { describe, expect, it } from "vitest";

import type { WorkerRequest, WorkerResponse } from "../../src/domain/workerProtocol";
import { createWorkerClient, type WorkerLike } from "../../src/hooks/useWorkerClient";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

const createHarness = () => {
  let state = createInitialWorkerState();
  const queue: WorkerResponse[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    post(request: WorkerRequest): void {
      const step = handleWorkerRequest(state, request);
      state = step.state;
      queue.push(step.response);
    },
    terminate(): void {
      return;
    },
  };
  const received: string[] = [];
  const client = createWorkerClient(worker, (response) => {
    received.push(response.id);
  });
  const flush = (): void => {
    queue.splice(0).forEach((data) => worker.onmessage?.({ data }));
  };
  return { client, flush, received };
};

const result = { action: "beautify", format: "json", revision: 1, text: "1" } as const;
const source = { revision: 1, text: '{"a":1}' };

describe("worker client job kinds", () => {
  it("delivers both answers of setSource followed by validateResult", () => {
    const { client, flush, received } = createHarness();
    const ids = [client.setSource(source), client.validateResult(result)];
    flush();
    expect(received).toEqual(ids);
  });

  it("delivers interleaved requests of every kind", () => {
    const { client, flush, received } = createHarness();
    const ids = [
      client.setSource(source),
      client.validateResult(result),
      client.analyzeRepair(source),
      client.convert(1, "yaml"),
      client.validateSchema(1, "{}"),
      client.validateResult(result, "repair"),
    ];
    flush();
    expect(received).toEqual(ids);
  });

  it("replaces only the older job of the same kind; format and convert are one", () => {
    const { client, flush, received } = createHarness();
    client.setSource(source);
    client.format(1, "beautify");
    const convert = client.convert(1, "yaml");
    client.validateResult(result);
    const validation = client.validateResult(result);
    flush();
    expect(received.slice(1)).toEqual([convert, validation]);
  });

  it("drops every running job on invalidate", () => {
    const { client, flush, received } = createHarness();
    client.setSource(source);
    client.format(1, "beautify");
    client.validateSchema(1, "{}");
    client.invalidate();
    flush();
    expect(received).toEqual([]);
  });
});
