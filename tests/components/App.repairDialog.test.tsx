import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  click,
  editorView,
  renderApp,
  setupAppTest,
  typeInput,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const SAFE = '{"a":1 "b":2}';
const AMBIGUOUS = '"name" "John"';

const repairButton = () => screen.getByRole("button", { name: /repair json/i });

async function openRepair(text: string) {
  const view = await renderApp();
  typeInput(view.container, text);
  await waitFor(
    () => {
      expect(repairButton()).toBeEnabled();
    },
    { timeout: 5_000 },
  );
  await click(/repair json/i);
  return { ...view, dialog: await screen.findByRole("dialog") };
}

const pressEscape = () =>
  act(async () => {
    fireEvent.keyDown(document, { key: "Escape" });
    await Promise.resolve();
  });

describe("opening a repair dialog", () => {
  it.each([
    [SAFE, "Review safe repair"],
    [AMBIGUOUS, "Choose a repair"],
    ["{'jhon'}", "Manual Editing Required"],
  ])("focuses the heading and makes the page inert (%s)", async (input, title) => {
    const { container, dialog } = await openRepair(input);

    expect(dialog).toHaveAccessibleName(title);
    expect(screen.getByRole("heading", { name: title })).toHaveFocus();
    expect(container).toHaveAttribute("inert");
    await pressEscape();
    expect(container).not.toHaveAttribute("inert");
    expect(repairButton()).toHaveFocus();
  });
});

describe("focus after closing", () => {
  it.each([
    ["Reject", () => click("Reject")],
    ["Close", () => click("Close")],
    ["Escape", pressEscape],
    [
      "backdrop",
      () =>
        act(async () => {
          fireEvent.click(screen.getByRole("dialog"));
          await Promise.resolve();
        }),
    ],
  ])("returns to Repair JSON after %s", async (_name, close) => {
    const { container } = await openRepair(SAFE);

    await close();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(repairButton()).toHaveFocus();
    expect(editorView(container).state.doc.toString()).toBe(SAFE);
    expect(screen.getByText("No result yet")).toBeInTheDocument();
  });

  it("goes to the result view after Accept", async () => {
    await openRepair(SAFE);

    await click("Accept repair");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Result view" })).toHaveFocus();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes to the result view after Apply", async () => {
    const { dialog } = await openRepair(AMBIGUOUS);

    fireEvent.click(within(dialog).getAllByRole("radio")[0] as Element);
    await click("Apply selected fix");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Result view" })).toHaveFocus();
    });
  });

  it("goes to the Result tab on phones", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 1023px)",
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    await openRepair(SAFE);

    await click("Accept repair");

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "Result" })).toHaveFocus();
    });
    expect(screen.getByRole("tab", { name: "Result" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it.each([
    ["[[1,2]", 3],
    [AMBIGUOUS, 0],
    ["{'jhon'}", null],
  ])("goes to the input after Edit manually (%s)", async (input, offset) => {
    const { container } = await openRepair(input);

    await click("Edit manually");

    const view = editorView(container);
    expect(view.contentDOM).toHaveFocus();
    if (offset !== null) expect(view.state.selection.main.head).toBe(offset);
    expect(view.state.doc.toString()).toBe(input);
  });

  it("puts the caret at the first change of the selected choice", async () => {
    const { container, dialog } = await openRepair("[[1,2]");

    fireEvent.click(within(dialog).getByRole("radio", { description: /\[\[1,2\]\]/ }));
    await click("Edit manually");

    expect(editorView(container).state.selection.main.head).toBe(6);
  });
});

describe("choice dialog", () => {
  it("compares the selected choice and keeps Apply disabled until then", async () => {
    const { dialog } = await openRepair(AMBIGUOUS);

    expect(dialog).toHaveAccessibleDescription(/cannot safely choose/i);
    const radios = within(dialog).getAllByRole("radio");
    expect(radios.filter((radio) => (radio as HTMLInputElement).checked)).toEqual([]);
    expect(within(dialog).queryByRole("group", { name: "Proposed result" })).toBeNull();
    expect(
      within(dialog).getByText("Apply selected fix").closest("button"),
    ).toBeDisabled();

    fireEvent.click(radios[1] as Element);

    expect(
      within(dialog).getByRole("group", { name: "Proposed result" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("Apply selected fix").closest("button"),
    ).toBeEnabled();
  });
});
