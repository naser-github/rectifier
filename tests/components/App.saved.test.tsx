import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { del, set } from "idb-keyval";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../src/app/App";
import {
  click,
  editorView,
  FakeWorker,
  renderApp,
  setupAppTest,
  typeInput,
} from "../helpers/appHarness";

const store = vi.hoisted(() => new Map<string, unknown>());

vi.mock("idb-keyval", () => ({
  get: vi.fn((key: string) => Promise.resolve(store.get(key))),
  set: vi.fn((key: string, value: unknown) => {
    store.set(key, value);
    return Promise.resolve();
  }),
  del: vi.fn((key: string) => {
    store.delete(key);
    return Promise.resolve();
  }),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

beforeEach(() => {
  store.clear();
  // Node's own `localStorage` global hides the jsdom one
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
  vi.mocked(set).mockClear();
  vi.mocked(del).mockClear();
});

/** Longer than the 1.5 s save delay. */
const waitPastSaveDelay = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 1_700)));

const clearSavedWorkspace = async (): Promise<void> => {
  await click(/stays in this browser/i);
  await click("Clear saved workspace");
  await click("Confirm clear");
};

/** Unmounts and mounts again, then waits for the stored workspace to load. */
const reload = async () => {
  cleanup();
  const view = render(<App />);
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  return view;
};

describe("Clear input", () => {
  it("is stored at once and survives an immediate reload", async () => {
    await renderApp();

    await click("Clear input");
    expect(set).toHaveBeenCalledWith(
      "rectifier-workspace",
      expect.objectContaining({ input: "", isCleared: true }),
    );

    const view = await reload();
    expect(editorView(view.container).state.doc.toString()).toBe("");
  });

  it("survives a reload that aborts the database write", async () => {
    await renderApp();
    await waitPastSaveDelay();
    vi.mocked(set).mockImplementationOnce(() => new Promise<void>(() => undefined));

    await click("Clear input");

    const view = await reload();
    expect(editorView(view.container).state.doc.toString()).toBe("");
  });

  it("is also kept when the input is deleted by typing", async () => {
    const { container } = await renderApp();

    typeInput(container, "");

    const view = await reload();
    expect(editorView(view.container).state.doc.toString()).toBe("");
  });
});

describe("Clear saved workspace", () => {
  it("writes nothing afterwards, also when a late worker answer arrives", async () => {
    const { container } = await renderApp();
    FakeWorker.held = true;
    typeInput(container, "[7]");
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));

    await clearSavedWorkspace();
    vi.mocked(set).mockClear();
    await FakeWorker.flush();
    await waitPastSaveDelay();

    expect(set).not.toHaveBeenCalled();
    expect(editorView(container).state.doc.toString()).toBe("[7]");
    const view = await reload();
    await waitFor(() => {
      expect(editorView(view.container).state.doc.toString()).toContain('"John"');
    });
  });

  it("saves again after a real edit", async () => {
    const { container } = await renderApp();
    await clearSavedWorkspace();

    typeInput(container, "[8]");
    await waitPastSaveDelay();

    expect(set).toHaveBeenLastCalledWith(
      "rectifier-workspace",
      expect.objectContaining({ input: "[8]" }),
    );
  });
});

describe("Browser storage dialog focus", () => {
  const opener = () => screen.getByRole("button", { name: /stays in this browser/i });
  const openDialog = async (): Promise<void> => {
    opener().focus();
    await click(/stays in this browser/i);
  };

  it.each(["Close", "Escape", "Confirm clear"])(
    "returns to the button that opened it after %s",
    async (how) => {
      await renderApp();
      await openDialog();

      if (how === "Escape") fireEvent.keyDown(document, { key: "Escape" });
      else {
        if (how === "Confirm clear") await click("Clear saved workspace");
        await click(how);
      }

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(opener()).toHaveFocus();
    },
  );

  it("starts the confirm step on Cancel", async () => {
    await renderApp();
    await openDialog();

    await click("Clear saved workspace");

    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });
});
