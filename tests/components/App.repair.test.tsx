import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import * as engine from "../../src/engine/repair/candidates";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import {
  FakeWorker,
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

const CUT_WARNING = /may have been cut/i;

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

/** Text of the proposed result, without screen reader labels. */
const proposed = (dialog: HTMLElement) => {
  const pane = within(dialog)
    .getByRole("group", { name: "Proposed result" })
    .cloneNode(true) as HTMLElement;
  pane.querySelectorAll(".sr-only").forEach((node) => {
    node.remove();
  });
  return pane.textContent;
};

const resultText = (container: HTMLElement) =>
  editorView(container, 1).state.doc.toString();

describe("worker to enabled button", () => {
  it.each([
    ["{'a':1,}", '{"a":1}'],
    ['{"a":1 "b":2 "c":3}', '{"a":1, "b":2, "c":3}'],
    ["[1 2]", "[1, 2]"],
    ['[{"a":1} {"a":2}]', '[{"a":1}, {"a":2}]'],
    ['{"a":[1] "b":2}', '{"a":[1], "b":2}'],
  ])("repairs %s without a cut-file warning", async (input, expected) => {
    const { container, dialog } = await openRepair(input);

    expect(proposed(dialog)).toBe(expected);
    expect(within(dialog).queryByText(CUT_WARNING)).toBeNull();
    await click("Accept repair");

    await waitFor(() => {
      expect(resultText(container)).toBe(expected);
    });
    expect(editorView(container).state.doc.toString()).toBe(input);
  });

  it("keeps {'jhon'} manual", async () => {
    const { dialog } = await openRepair("{'jhon'}");

    expect(within(dialog).getByText("Manual Editing Required")).toBeInTheDocument();
  });

  it.each(['{"a":1', "[12"])("warns before Accept for %s", async (input) => {
    const { dialog } = await openRepair(input);

    expect(within(dialog).getByText(CUT_WARNING)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Accept repair" })).toBeEnabled();
  });

  it.each([
    ["[[1,2]", "[[1,2]]"],
    ["[[1,2]", "[[1],2]"],
    ['"name" "John"', '{"name": "John"}'],
    ['"name" "John"', '["name", "John"]'],
  ])("applies exactly the chosen repair of %s: %s", async (input, expected) => {
    const { container, dialog } = await openRepair(input);

    expect(within(dialog).queryByRole("button", { name: "Accept repair" })).toBeNull();
    await act(async () => {
      const radio = within(dialog)
        .getAllByRole<HTMLInputElement>("radio")
        .find((each) => {
          fireEvent.click(each);
          return proposed(dialog) === expected;
        });
      expect(radio).toBeChecked();
      await Promise.resolve();
    });
    await click("Apply selected fix");

    await waitFor(() => {
      expect(resultText(container)).toBe(expected);
    });
    expect(editorView(container).state.doc.toString()).toBe(input);
  });

  it("warns beside the choice that adds a closer at the end", async () => {
    const { dialog } = await openRepair("[[1,2]");
    const warned = within(dialog).getByRole("note").closest<HTMLElement>(".border");
    if (warned === null) throw new Error("no warned card");

    expect(warned).toHaveTextContent("[[1,2]]");
    fireEvent.click(within(warned).getByRole("radio"));
    expect(within(dialog).getAllByText(CUT_WARNING)).toHaveLength(1);
    expect(proposed(dialog)).toBe("[[1,2]]");
  });
});

describe("what goes to the worker", () => {
  it("validates without creating candidates and repairs without source text", async () => {
    const generate = vi.spyOn(engine, "generateVerifiedRepairCandidates");
    const posted = vi.spyOn(FakeWorker.prototype, "postMessage");
    const view = await renderApp();
    typeInput(view.container, "{'secret':1,}");
    await waitFor(() => {
      expect(repairButton()).toBeEnabled();
    });
    expect(generate).not.toHaveBeenCalled();

    await click(/repair json/i);
    await screen.findByRole("dialog");

    const requests = posted.mock.calls
      .map(([request]) => request)
      .filter((request) => request.kind === "analyze-repair");
    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0] ?? {}).sort()).toEqual(["id", "kind", "revision"]);
    expect(generate).toHaveBeenCalledTimes(1);
    generate.mockRestore();
    posted.mockRestore();
  });
});

describe("4,000 trailing commas in the worker", () => {
  it("validates and analyses in under 500 ms each", () => {
    const text = `[${Array.from({ length: 4_000 }, () => '{"a":1,}').join(",\n")}]`;

    let start = performance.now();
    const validated = handleWorkerRequest(createInitialWorkerState(), {
      id: "1",
      kind: "set-source",
      source: { revision: 1, text },
    });
    const validationMs = performance.now() - start;

    start = performance.now();
    const analyzed = handleWorkerRequest(validated.state, {
      id: "2",
      kind: "analyze-repair",
      revision: 1,
    });
    const analysisMs = performance.now() - start;

    console.log(
      `4,000 commas: validation ${validationMs.toFixed(0)} ms, analysis ${analysisMs.toFixed(0)} ms`,
    );
    if (validated.response.kind !== "source-validated") throw new Error("validation");
    expect(validated.response.eligibility.isEligible).toBe(true);
    expect(validated.response.diagnostics.at(-1)?.position.line).toBe(4_000);
    if (
      analyzed.response.kind !== "repair-analysis-complete" ||
      analyzed.response.analysis.kind !== "safe"
    ) {
      throw new Error("analysis");
    }
    expect(analyzed.response.analysis.candidate.edits).toHaveLength(4_000);
    expect(validationMs).toBeLessThan(500);
    expect(analysisMs).toBeLessThan(500);
  }, 30_000);
});
