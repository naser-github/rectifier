import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../src/app/App";
import type { WorkerRequest } from "../../src/domain/workerProtocol";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

const liveWorkers = new Set<FakeWorker>();

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  private state = createInitialWorkerState();

  constructor() {
    liveWorkers.add(this);
  }

  postMessage(request: WorkerRequest): void {
    if (!liveWorkers.has(this)) return;
    const step = handleWorkerRequest(this.state, request);
    this.state = step.state;
    queueMicrotask(() => this.onmessage?.({ data: step.response }));
  }

  terminate(): void {
    liveWorkers.delete(this);
  }
}

class FakeResizeObserver {
  observe(): void {
    return;
  }
  unobserve(): void {
    return;
  }
  disconnect(): void {
    return;
  }
}

beforeEach(() => {
  liveWorkers.clear();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App under Strict Mode", { timeout: 60_000 }, () => {
  it("keeps exactly one working worker and terminates it on unmount", async () => {
    const view = render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await screen.findByText("Example JSON", {}, { timeout: 15_000 });

    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("file input missing");
    const file = Object.assign(new File(['{"a":1}'], "a.json"), {
      text: () => Promise.resolve('{"a":1}'),
    });
    fireEvent.change(input, { target: { files: [file] } });

    await screen.findByText("Valid JSON", {}, { timeout: 15_000 });
    expect(liveWorkers.size).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: /minify/i }));
    await waitFor(() => {
      // Always rendered now; enabled means a result exists.
      expect(
        screen.getByRole("button", { name: "Download result" }),
      ).not.toHaveAttribute("aria-disabled");
    });
    expect(liveWorkers.size).toBe(1);

    view.unmount();
    expect(liveWorkers.size).toBe(0);
  });
});
