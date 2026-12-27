import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, vi } from "vitest";

import { App } from "../../src/app/App";
import type { WorkerRequest } from "../../src/domain/workerProtocol";
import { packResponse, type PackedResponse } from "../../src/lib/packedResponse";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

/** Real request handler behind a Worker stand-in whose answers can be held back. */
export class FakeWorker {
  static held = false;
  /** Every worker the app started, oldest first. */
  static instances: FakeWorker[] = [];
  private static queue: (() => void)[] = [];

  static reset(): void {
    FakeWorker.held = false;
    FakeWorker.queue = [];
    FakeWorker.instances = [];
  }

  /** The running worker dies, as after an uncaught error. */
  static async crash(): Promise<void> {
    await act(async () => {
      FakeWorker.instances.at(-1)?.onerror?.();
      await Promise.resolve();
    });
  }

  static async flush(): Promise<void> {
    await act(async () => {
      FakeWorker.queue.splice(0).forEach((deliver) => {
        deliver();
      });
      await Promise.resolve();
    });
  }

  onmessage: ((event: { data: PackedResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  private state = createInitialWorkerState();
  private isTerminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(request: WorkerRequest): void {
    const step = handleWorkerRequest(this.state, request);
    this.state = step.state;
    const deliver = (): void => {
      if (this.isTerminated) return;
      this.onmessage?.({ data: packResponse(step.response).message });
    };
    if (FakeWorker.held) FakeWorker.queue.push(deliver);
    else queueMicrotask(deliver);
  }

  terminate(): void {
    this.isTerminated = true;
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

// jsdom cannot measure text, and CodeMirror asks for it while a test waits
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

export function setupAppTest(): void {
  beforeEach(() => {
    FakeWorker.reset();
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
}

export async function renderApp() {
  const view = render(<App />);
  await screen.findByText("Example JSON", {}, { timeout: 15_000 });
  // The editor is created in an effect, which can run after the status shows
  await waitFor(() => {
    expect(editorView(view.container).state.doc.toString()).toContain('"John"');
  });
  return view;
}

export function editorView(container: HTMLElement, index = 0): EditorView {
  const element = container.querySelectorAll<HTMLElement>(".cm-editor")[index];
  const view = element ? EditorView.findFromDOM(element) : null;
  if (!view) throw new Error(`editor ${String(index)} missing`);
  return view;
}

export function typeInput(container: HTMLElement, text: string): void {
  const view = editorView(container);
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
}

export async function upload(container: HTMLElement, text: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("file input missing");
  const file = Object.assign(new File([text], "a.json"), {
    text: () => Promise.resolve(text),
  });
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
    await Promise.resolve();
  });
}

/**
 * The native button behind a control. A disabled control exposes its
 * DisabledReason wrapper, which jest-dom would read as enabled.
 */
export function control(name: string | RegExp): HTMLElement {
  const exposed = screen.getByRole("button", { name });
  return exposed.querySelector("button") ?? exposed;
}

export async function click(name: string | RegExp): Promise<void> {
  const target = control(name);
  expect(target).toBeEnabled();
  await act(async () => {
    fireEvent.click(target);
    await Promise.resolve();
  });
}

export async function convertTo(format: "YAML" | "XML" | "CSV"): Promise<void> {
  await click(/^convert$/i);
  await click(`Convert to ${format}`);
}
