import "@testing-library/jest-dom/vitest";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { EditorView } from "@codemirror/view";
import { get } from "idb-keyval";
import { describe, expect, it, vi } from "vitest";

import { INITIAL_WORKSPACE_STATE } from "../../src/domain/workspace";
import {
  click,
  editorView,
  renderApp,
  setupAppTest,
  typeInput,
  upload,
} from "../helpers/appHarness";
import { render } from "@testing-library/react";
import { App } from "../../src/app/App";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const undo = (view: EditorView): string => {
  act(() => {
    fireEvent.keyDown(view.contentDOM, { key: "z", code: "KeyZ", ctrlKey: true });
  });
  return view.state.doc.toString();
};

const replace = (view: EditorView, text: string): void => {
  act(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      userEvent: "input.type",
    });
  });
};

describe("undo never brings back another document", () => {
  it.each(["[9]", "[1]"])("after uploading %s over typed [1]", async (next) => {
    const { container } = await renderApp();
    typeInput(container, "[1]");

    await upload(container, next);

    expect(undo(editorView(container))).toBe(next);
  });

  it("after Clear", async () => {
    const { container } = await renderApp();
    typeInput(container, "[1]");

    await click("Clear input");

    expect(undo(editorView(container))).toBe("");
  });

  it("after a restore", async () => {
    vi.mocked(get).mockResolvedValueOnce({
      ...INITIAL_WORKSPACE_STATE,
      input: "[5]",
      revision: 2,
    });
    const view = render(<App />);
    await waitFor(() => {
      expect(editorView(view.container).state.doc.toString()).toBe("[5]");
    });

    expect(undo(editorView(view.container))).toBe("[5]");
  });

  it("after a new action whose result is identical", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");
    await click("Minify");
    replace(editorView(container, 1), "[1]x");

    await click("Minify");

    expect(undo(editorView(container, 1))).toBe("[1]");
    expect(screen.getByRole("button", { name: "Download result" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });
});

describe("the result editor", () => {
  it("keeps the user's selection through validation and can undo", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");
    await click("Minify");
    const view = editorView(container, 1);

    replace(view, "[1,23]");
    await act(async () => {
      view.contentDOM.focus();
      view.dispatch({ selection: { anchor: 1, head: 4 } });
      await Promise.resolve();
    });

    expect(view.state.selection.main.from).toBe(1);
    expect(view.state.selection.main.to).toBe(4);
    expect(editorView(container, 1)).toBe(view);
    expect(undo(view)).toBe("[1]");
  });
});
