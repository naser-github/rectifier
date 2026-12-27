import "@testing-library/jest-dom/vitest";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MAX_DIAGNOSTICS } from "../../src/domain/diagnostics";
import { brokenJsonCases } from "../fixtures/broken-json-cases";
import {
  click,
  editorView,
  FakeWorker,
  renderApp,
  setupAppTest,
  typeInput,
  upload,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const must = <T,>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error("element missing");
  return value;
};

const MORE_ERRORS = "More errors may appear after you fix this one.";
const BROKEN = '{\n  "a": 1\n  "b": 2\n}';

const tray = () => screen.getByRole("region", { name: "Validation status" });
const drawer = () => screen.queryByRole("dialog", { name: "JSON Schema" });
const schemaBox = () => screen.getByPlaceholderText(/paste or upload a json schema/i);
const opener = () => screen.getByRole("button", { name: "Schema", hidden: true });

/** Makes the app see a window below 1024px. */
const narrowWindow = (): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 1023px)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};

const openFrom = async (button: HTMLElement): Promise<void> => {
  button.focus();
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
};

const pressEscape = (): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
};

describe("schema drawer", () => {
  it.each([
    ["edge tab on a wide window", false],
    ["tab row button on a narrow window", true],
  ])("opens from the %s and returns focus to it", async (_, isNarrow) => {
    if (isNarrow) narrowWindow();
    await renderApp();
    const button = opener();
    const row = must(screen.getByRole("tablist").parentElement);
    expect(row.contains(button)).toBe(isNarrow);

    await openFrom(button);
    expect(drawer()).toBeInTheDocument();
    expect(schemaBox()).toHaveFocus();

    pressEscape();
    expect(drawer()).toBeNull();
    expect(button).toHaveFocus();
  });

  it("closes with the close button and returns focus", async () => {
    await renderApp();
    const button = opener();
    await openFrom(button);

    await click("Close schema drawer");

    expect(drawer()).toBeNull();
    expect(button).toHaveFocus();
  });

  it("is not modal on a wide window and leaves Escape in the input alone", async () => {
    const { container } = await renderApp();
    await openFrom(opener());

    expect(drawer()).not.toHaveAttribute("aria-modal");
    expect(container.querySelector("[inert]")).toBeNull();
    act(() => {
      editorView(container).contentDOM.focus();
    });
    pressEscape();
    expect(drawer()).toBeInTheDocument();
  });

  it("is a modal sheet below 1024px", async () => {
    narrowWindow();
    const { container } = await renderApp();
    const button = opener();
    await openFrom(button);

    expect(drawer()).toHaveAttribute("aria-modal", "true");
    for (const outside of [
      screen.getByRole("banner", { hidden: true }),
      screen.getByRole("main", { hidden: true }),
      container.querySelector('[aria-label="Validation status"]'),
      button,
    ]) {
      expect(outside?.closest("[inert]")).not.toBeNull();
    }

    // Tab wraps inside the sheet
    const inside = within(must(drawer()));
    const close = inside.getByRole("button", { name: "Close schema drawer" });
    const last = inside.getByRole("button", { name: "Check Schema" });
    act(() => {
      last.focus();
    });
    fireEvent.keyDown(last, { key: "Tab" });
    expect(close).toHaveFocus();

    pressEscape();
    expect(container.querySelector("[inert]")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("shows a refused schema file inside the sheet, which hides the tray", async () => {
    narrowWindow();
    const { container } = await renderApp();
    await openFrom(opener());
    const picker = must(drawer()).querySelector('input[type="file"]');

    await act(async () => {
      fireEvent.change(must(picker), {
        target: { files: [new File(["x"], "a.txt")] },
      });
      await Promise.resolve();
    });

    expect(within(must(drawer())).getByRole("alert")).toHaveTextContent(
      "Only .json files",
    );
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe("status tray", () => {
  it("shows the valid state with a check mark", async () => {
    await renderApp();

    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
    expect(tray()).toHaveTextContent("✓");
    expect(within(tray()).queryByRole("button", { name: "Go to error" })).toBeNull();
  });

  it("shows the checking state", async () => {
    const { container } = await renderApp();
    FakeWorker.held = true;

    typeInput(container, '{"a":1}');

    expect(tray()).toHaveTextContent("…");
    expect(tray()).toHaveTextContent("Checking JSON");
  });

  it("shows the empty state", async () => {
    await renderApp();

    await click("Clear input");

    expect(tray()).toHaveTextContent("No JSON yet");
    expect(tray()).toHaveTextContent("Paste or upload JSON to start.");
    expect(within(tray()).queryByRole("button", { name: "Go to error" })).toBeNull();
  });

  it("counts errors and Go to error puts the caret on the first one", async () => {
    const { container } = await renderApp();
    await upload(container, BROKEN);
    await waitFor(() => {
      expect(tray()).toHaveTextContent("1 error");
    });
    expect(tray()).toHaveTextContent("First error at line 3, column 3.");
    act(() => {
      editorView(container).dispatch({ selection: { anchor: 0 } });
    });

    await click("Go to error");

    const view = editorView(container);
    const caret = view.state.selection.main;
    expect(caret.empty).toBe(true);
    expect(caret.head).toBe(BROKEN.indexOf('"b"'));
    expect(view.contentDOM).toHaveFocus();
  });

  it("says that more errors may follow only when some are hidden", async () => {
    const { container } = await renderApp();

    await upload(container, brokenJsonCases.find((row) => row.id === 60)?.input ?? "");
    await waitFor(() => {
      expect(tray()).toHaveTextContent(MORE_ERRORS);
    });
    // The count stays the number of certain errors.
    expect(within(tray()).getByText("1 error")).toBeInTheDocument();
    expect(within(tray()).getAllByRole("listitem")).toHaveLength(1);

    await upload(container, '{"a":1,}');
    await waitFor(() => {
      expect(tray()).toHaveTextContent("Trailing comma is not allowed in JSON.");
    });
    expect(within(tray()).getByText("1 error")).toBeInTheDocument();
    expect(tray()).not.toHaveTextContent(MORE_ERRORS);

    await upload(container, '{"a":1}');
    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
    expect(tray()).not.toHaveTextContent(MORE_ERRORS);
  });

  it("says it when the only uncertain error is number 10,001", async () => {
    const { container } = await renderApp();
    const certain = Array(MAX_DIAGNOSTICS - 1)
      .fill("01")
      .join(",");

    await upload(container, `[${certain}} @`);

    await waitFor(() => {
      expect(tray()).toHaveTextContent("10,000+ errors");
    });
    expect(tray()).toHaveTextContent(MORE_ERRORS);
  });

  it("shows upload and size errors as a line inside the card", async () => {
    const { container } = await renderApp();
    const picker = must(container.querySelector('input[type="file"]'));

    await act(async () => {
      fireEvent.change(picker, { target: { files: [new File(["x"], "a.txt")] } });
      await Promise.resolve();
    });
    expect(within(tray()).getByRole("alert")).toHaveTextContent("Only .json files");
    // The card still tells the state of the text on screen
    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });

    await act(async () => {
      fireEvent.change(picker, {
        target: {
          files: [
            Object.assign(new File(["x"], "b.json"), {
              text: () => Promise.resolve(" ".repeat(10 * 1024 * 1024 + 1)),
            }),
          ],
        },
      });
      await Promise.resolve();
    });
    expect(within(tray()).getByRole("alert")).toHaveTextContent("10 MB");
  });
});
