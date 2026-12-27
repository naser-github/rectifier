/** The likely level through the whole app, with the real rules. */
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  click,
  control,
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

const INPUT = '{"a":True /* note */ "b":2}';

/** A list with one object and one comment on each line. */
const commentedDocument = () => {
  const comments = Array.from({ length: 1_000 }, (_, index) => {
    const note = `note ${String(index)}, old: [${String(index)}]`;
    return [`// ${note}`, `/* ${note} */`, `# ${note}`][index % 3] ?? "";
  });
  const lines = comments.map(
    (comment, index) =>
      `  {"id": ${String(index)}, "url": "http://x/#a"}${index < 999 ? "," : ""} ${comment}`,
  );
  return { comments, text: `[\n${lines.join("\n")}\n]` };
};

const openRepair = async (text: string) => {
  const { container } = await renderApp();
  typeInput(container, text);
  await waitFor(
    () => {
      expect(control(/repair json/i)).toBeEnabled();
    },
    { timeout: 5_000 },
  );
  await click(/repair json/i);
  return { container, dialog: await screen.findByRole("dialog") };
};

describe("a likely repair in the app", () => {
  it("opens the likely dialog, and Accept gives a checked result", async () => {
    const { container, dialog } = await openRepair(INPUT);

    expect(dialog).toHaveAccessibleName("Review likely repair");
    expect(
      within(dialog).getAllByRole("button", { name: /^Assumption/u }),
    ).toHaveLength(2);
    await click("Accept likely repair");

    const view = await screen.findByRole("region", { name: "Result view" });
    await waitFor(() => {
      expect(view).toHaveFocus();
    });
    expect(editorView(container, 1).state.doc.toString()).toBe('{"a":true,   "b":2}');
    expect(editorView(container).state.doc.toString()).toBe(INPUT);
  });

  it("leaves everything as it was after Reject", async () => {
    const { container } = await openRepair(INPUT);
    await click("Reject");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(control(/repair json/i)).toHaveFocus();
    expect(editorView(container).state.doc.toString()).toBe(INPUT);
    expect(screen.getByText("No result yet")).toBeInTheDocument();
  });

  it("shows every one of 1,000 comments in full", async () => {
    const { comments, text } = commentedDocument();
    const { container, dialog } = await openRepair(text);
    const box = within(dialog).getByRole("region", { name: /had to assume/u });
    expect(box).toHaveTextContent("Check all 1,000 assumptions before you accept.");

    const shown: string[] = [];
    const places: string[] = [];
    for (let page = 0; page < 10; page += 1) {
      if (page > 0) fireEvent.click(within(box).getByLabelText("Next assumptions"));
      for (const row of within(box).getByRole("list").querySelectorAll("li button")) {
        shown.push(row.querySelector("code")?.textContent ?? "");
        places.push(/Line \d+/u.exec(row.textContent)?.[0] ?? "");
      }
    }
    expect(shown).toEqual(comments);
    // The first line holds only the opening bracket.
    expect(places).toEqual(comments.map((_, index) => `Line ${String(index + 2)}`));

    await click("Accept likely repair");
    await screen.findByRole("region", { name: "Result view" });
    const result = editorView(container, 1).state.doc.toString();
    expect(JSON.parse(result)).toEqual(
      comments.map((_, index) => ({ id: index, url: "http://x/#a" })),
    );
  }, 60_000);

  it("opens the safe dialog only without an assumption", async () => {
    const { dialog } = await openRepair('{"a":1 "b":2}');
    expect(dialog).toHaveAccessibleName("Review safe repair");
  });

  it("offers choices with their boxes", async () => {
    const { dialog } = await openRepair("[None,[1,2]");

    expect(dialog).toHaveAccessibleName("Choose a repair");
    expect(within(dialog).getAllByRole("region")).toHaveLength(2);
    fireEvent.click(
      within(dialog).getAllByRole("button", { name: /^Assumption/u })[1] as Element,
    );
    expect(within(dialog).getAllByRole("radio")[1]).not.toBeChecked();
    fireEvent.click(within(dialog).getAllByRole("radio")[1] as Element);
    await click("Apply selected fix");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
});
