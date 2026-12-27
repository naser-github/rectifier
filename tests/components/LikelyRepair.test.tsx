import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render as renderBare,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RepairChoiceDialog } from "../../src/components/errors/RepairChoiceDialog";
import { RepairPreviewDialog } from "../../src/components/errors/RepairPreviewDialog";
import { TooltipProvider } from "../../src/components/ui/Tooltip";
import type { RepairCandidate } from "../../src/domain/repair";
import { likelyCandidate } from "../fixtures/likelyCandidate";
import { assume, change } from "../fixtures/madeUpLikelyRules";

// A thousand rows are slow to search beside other tests.
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

const preview = (input: string, candidate: RepairCandidate) => {
  const onAccept = vi.fn();
  const onReject = vi.fn();
  render(
    <RepairPreviewDialog
      input={input}
      candidate={candidate}
      open={true}
      onAccept={onAccept}
      onReject={onReject}
    />,
  );
  return { onAccept, onReject };
};

const box = () => screen.getByRole("region", { name: /had to assume something/u });
const rows = () => within(box()).getAllByRole("button", { name: /^Assumption \d+:/u });
const row = (index: number): HTMLElement => {
  const found = rows().at(index);
  if (found === undefined) throw new Error("no such row");
  return found;
};
const pane = (name: "Original input" | "Proposed result") =>
  screen.getByRole("group", { name });

const INPUT = '{\n  "a": True /* one  */\n}';
const CANDIDATE = likelyCandidate(
  INPUT,
  [change(9, 13, "true", "python-word"), change(14, 24, " ", "comment")],
  [assume("python-word", 9, 13), assume("comment", 14, 24)],
);

describe("the preview of a likely repair", () => {
  it("has its own title, button and box", () => {
    const { onAccept, onReject } = preview(INPUT, CANDIDATE);

    expect(screen.getByRole("dialog")).toHaveAccessibleName("Review likely repair");
    expect(box()).toHaveClass("border-2", "border-red-accent");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/safe|syntax change/iu);
    expect(screen.queryByRole("button", { name: "Accept repair" })).toBeNull();

    screen.getByRole("button", { name: "Accept likely repair" }).click();
    expect(onAccept).toHaveBeenCalledOnce();
    screen.getByRole("button", { name: "Reject" }).click();
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("shows the place, the full text and both values of each assumption", () => {
    preview(INPUT, CANDIDATE);

    expect(rows()).toHaveLength(2);
    expect(row(0)).toHaveAccessibleName(/Line 2, column 8$/u);
    expect(row(0)).toHaveTextContent("Before: True After: true");
    expect(row(1)).toHaveAccessibleName(/Line 2, column 13$/u);
    expect(row(1)).toHaveAccessibleDescription(/\/\* one \*\/ After: a space/u);
  });

  it("always has the line that says what the comparison shows", () => {
    preview(INPUT, CANDIDATE);
    const status = screen.getByRole("status");
    expect(status).not.toHaveClass("empty:hidden");

    fireEvent.click(row(0));
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("The comparison shows line 2, column 8.");
  });

  it("shows a safe repair as before", () => {
    preview(
      "[1,]",
      likelyCandidate("[1,]", [change(2, 3, "", "trailing-comma")], [], {
        verification: {
          dataPreserved: true,
          preservation: "exact-source",
          result: "verified",
        },
      }),
    );

    expect(screen.getByRole("dialog")).toHaveAccessibleName("Review safe repair");
    expect(screen.getByText("1 syntax change")).toBeInTheDocument();
    expect(screen.queryByText(/had to assume/u)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("makes spaces at the end, tabs and invisible characters visible", () => {
    const input = '["a \u202eb\t  \n2]';
    preview(
      input,
      likelyCandidate(
        input,
        [change(9, 9, '"', "missing-line-quote"), change(9, 9, ",", "missing-comma")],
        [assume("missing-line-quote", 1, 9)],
      ),
    );

    expect(row(0)).toHaveTextContent('Before: "a [U+202E]b⇥␠␠');
    // The comma belongs to another change.
    expect(row(0)).toHaveTextContent(/After: "a \[U\+202E\]b⇥␠␠"$/u);
  });

  it("shows a very long text up to its end on request", () => {
    const comment = `/*${"x".repeat(30_000)}THE END*/`;
    const input = `[1${comment}]`;
    const end = 2 + comment.length;
    preview(
      input,
      likelyCandidate(
        input,
        [change(2, end, " ", "comment")],
        [assume("comment", 2, end)],
      ),
    );

    expect(box()).not.toHaveTextContent("THE END");
    const more = (name: RegExp) => {
      const button = screen.getByRole("button", { name });
      button.focus();
      fireEvent.click(button);
    };
    more(/28,011 characters left/u);
    expect(
      screen.getByRole("button", { name: /8,011 characters left/u }),
    ).toHaveFocus();
    more(/8,011 characters left/u);
    expect(row(0)).toHaveTextContent("THE END*/");
    expect(screen.queryByRole("button", { name: /characters left/u })).toBeNull();
    expect(row(0)).toHaveFocus();
  });
});

describe("a thousand assumptions", () => {
  // Two on each line, 30 characters apart, with text that fills the comparison.
  const line = `{"a":True,"${"b".repeat(60)}":True}`;
  const input = `[\n${Array.from({ length: 500 }, () => line).join(",\n")}\n]`;
  const starts = [...input.matchAll(/True/gu)].map(({ index }) => index);
  const candidate = likelyCandidate(
    input,
    starts.map((at) => change(at, at + 4, "true", "python-word")),
    starts.map((at) => assume("python-word", at, at + 4)),
  );

  it("shows all of them, 100 at a time, and tells equal ones apart", () => {
    preview(input, candidate);
    const names: string[] = [];
    for (let page = 1; page <= 10; page += 1) {
      expect(rows()).toHaveLength(100);
      names.push(...rows().map((button) => button.getAttribute("aria-label") ?? ""));
      if (page < 10) {
        fireEvent.click(screen.getByRole("button", { name: "Next assumptions" }));
      }
    }

    expect(new Set(names).size).toBe(1_000);
    expect(names[0]).toMatch(/Line 2, column 6$/u);
    expect(names[1]).toMatch(/Line 2, column 74$/u);
    expect(names.at(-1)).toMatch(/^Assumption 1000: .*Line 501, column 74$/u);
  });

  it("shows the place of the last one, which the comparison did not hold", () => {
    preview(input, candidate);
    expect(pane("Original input").querySelectorAll("del").length).toBeLessThan(1_000);
    expect(pane("Original input")).not.toHaveTextContent(/more change/u);

    fireEvent.click(screen.getByRole("button", { name: "Last assumptions" }));
    const last = row(-1);
    last.focus();
    fireEvent.click(last);

    expect(last).toHaveFocus();
    expect(last).toHaveAttribute("aria-current", "true");
    expect(last).toHaveTextContent("Shown in the comparison");
    expect(screen.getByRole("status")).toHaveTextContent(
      "The comparison shows line 501, column 74.",
    );
    for (const name of ["Original input", "Proposed result"] as const) {
      const marks = pane(name).querySelectorAll("[data-focused]");
      expect(marks).toHaveLength(1);
      expect(pane(name)).toHaveTextContent(/500 lines with 999 more changes …/u);
    }
    expect(
      screen.getByText("999 more changes are not shown. Accept applies all of them."),
    ).toBeInTheDocument();
    // A hidden change must not look like unchanged text.
    expect(pane("Proposed result")).not.toHaveTextContent("True");
  });
});

describe("a choice that rests on assumptions", () => {
  const input = "[True 1]";
  const safe: RepairCandidate = {
    ...likelyCandidate(input, [change(5, 5, ",", "missing-comma")], []),
    id: "safe-1",
    summary: "Insert a comma.",
  };
  const likely = likelyCandidate(
    input,
    [change(1, 5, "true", "python-word"), change(5, 5, ",", "missing-comma")],
    [assume("python-word", 1, 5)],
    { id: "likely-2", summary: "Read True as true" },
  );
  const choose = () => {
    const onApply = vi.fn();
    render(
      <RepairChoiceDialog
        input={input}
        choices={[safe, likely]}
        manualGuidance=""
        open={true}
        onApply={onApply}
        onEditManually={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    return onApply;
  };
  const radio = (name: string) => screen.getByRole("radio", { name });

  it("carries the box, and nothing is selected in advance", () => {
    choose();

    expect(screen.getAllByRole("region")).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    expect(radio("Insert a comma.")).not.toBeChecked();
    expect(radio("Read True as true")).not.toBeChecked();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/same data/u);
  });

  it("shows the place of an assumption without selecting its choice", () => {
    const onApply = choose();
    const status = screen.getByRole("status");
    row(0).focus();
    fireEvent.click(row(0));

    expect(row(0)).toHaveFocus();
    expect(row(0)).toHaveAttribute("aria-current", "true");
    expect(pane("Original input").querySelector("[data-focused]")).toHaveTextContent(
      "True",
    );
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("The comparison shows line 1, column 2.");
    expect(radio("Read True as true")).not.toBeChecked();
    expect(screen.getByText("Apply selected fix").closest("button")).toBeDisabled();

    fireEvent.click(radio("Read True as true"));
    expect(row(0)).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByText("Apply selected fix"));
    expect(onApply).toHaveBeenCalledWith(likely);
  });

  it("keeps the selected choice while the place of another one is shown", () => {
    const onApply = choose();
    const cardOf = (name: string) => radio(name).closest("div");
    fireEvent.click(radio("Insert a comma."));
    expect(cardOf("Insert a comma.")).toContainElement(pane("Original input"));

    fireEvent.click(row(0));
    const [first, second] = screen.getAllByRole("group", { name: "Original input" });
    expect(cardOf("Insert a comma.")).toContainElement(first ?? null);
    expect(first?.querySelector("[data-focused]")).toBeNull();
    expect(cardOf("Read True as true")).toContainElement(second ?? null);
    expect(second?.querySelector("[data-focused]")).not.toBeNull();
    fireEvent.click(screen.getByText("Apply selected fix"));
    expect(onApply).toHaveBeenCalledWith(safe);
  });

  it("is described as assumed, also when it is selected", () => {
    choose();
    const name = "Read True as true";
    expect(radio(name)).toHaveAccessibleDescription(/had to assume something/u);
    fireEvent.click(radio(name));
    expect(radio(name)).toHaveAccessibleDescription(/had to assume something/u);
    fireEvent.click(radio("Insert a comma."));
    expect(radio("Insert a comma.")).not.toHaveAccessibleDescription(/assume/u);
  });

  it("forgets the place when another choice is selected", () => {
    choose();
    fireEvent.click(row(0));
    fireEvent.click(radio("Insert a comma."));

    expect(row(0)).not.toHaveAttribute("aria-current");
    expect(pane("Original input").querySelector("[data-focused]")).toBeNull();
    expect(screen.getByText("1 syntax change")).toBeInTheDocument();
  });
});
