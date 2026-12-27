/** The likely level through the whole app, with rules made up for this test. */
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
vi.mock("../../src/engine/repair/assumptionChecks", async () => {
  const { MADE_UP_CHECKS } = await import("../fixtures/madeUpLikelyRules");
  return { ASSUMPTION_CHECKS: MADE_UP_CHECKS };
});
vi.mock("../../src/engine/repair/likelyReadings", async () => {
  const { findMadeUpReadings } = await import("../fixtures/madeUpLikelyRules");
  return { findLikelyReadings: findMadeUpReadings };
});

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const INPUT = '{"a":True /* note */ "b":2}';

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

  it("opens the safe dialog only without an assumption", async () => {
    const { dialog } = await openRepair('{"a":1 "b":2}');
    expect(dialog).toHaveAccessibleName("Review safe repair");
  });

  it("offers choices with their boxes", async () => {
    const { dialog } = await openRepair("[/* x */[1,2]");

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
