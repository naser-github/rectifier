import "@testing-library/jest-dom/vitest";

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RepairDiff } from "../../src/components/errors/RepairDiff";
import type { SyntaxEdit, SyntaxEditType } from "../../src/domain/repair";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";

const edit = (
  startOffset: number,
  endOffset: number,
  replacement: string,
): SyntaxEdit => {
  const type: SyntaxEditType =
    startOffset === endOffset ? "insert" : replacement === "" ? "remove" : "replace";
  return { startOffset, endOffset, kinds: ["missing-comma"], replacement, type };
};

const pane = (name: "Original input" | "Proposed result") =>
  screen.getByRole("group", { name });
const texts = (element: HTMLElement, selector: string) =>
  [...element.querySelectorAll(selector)].map((node) => node.textContent);
/** The pane without screen reader labels and gap rows. */
const source = (element: HTMLElement) => {
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".sr-only, [data-gap]").forEach((node) => {
    node.remove();
  });
  return copy.textContent;
};

describe("RepairDiff marks", () => {
  it("marks an insert, with a caret in the original", () => {
    const input = '{"a":1 "b":2}';
    render(<RepairDiff input={input} edits={[edit(6, 6, ",")]} />);

    expect(texts(pane("Proposed result"), "ins")).toEqual([","]);
    expect(texts(pane("Original input"), "ins, del")).toEqual([]);
    expect(within(pane("Original input")).getByText("insert here")).toHaveClass(
      "sr-only",
    );
    expect(source(pane("Original input"))).toBe(input);
    expect(source(pane("Proposed result"))).toBe('{"a":1, "b":2}');
    expect(pane("Proposed result").querySelector("ins")).toHaveClass(
      "underline",
      "text-red-accent",
    );
  });

  it("marks a removal, with a caret in the result", () => {
    render(<RepairDiff input='{"a":1,}' edits={[edit(6, 7, "")]} />);

    expect(texts(pane("Original input"), "del")).toEqual([","]);
    expect(texts(pane("Proposed result"), "ins, del")).toEqual([]);
    expect(
      within(pane("Proposed result")).getByText("removed here"),
    ).toBeInTheDocument();
    expect(source(pane("Proposed result"))).toBe('{"a":1}');
    expect(pane("Original input").querySelector("del")).toHaveClass(
      "line-through",
      "text-red-accent",
    );
  });

  it("marks a replacement in both panes", () => {
    render(<RepairDiff input="['a']" edits={[edit(1, 2, '"'), edit(3, 4, '"')]} />);

    expect(texts(pane("Original input"), "del")).toEqual(["'", "'"]);
    expect(texts(pane("Proposed result"), "ins")).toEqual(['"', '"']);
    expect(screen.queryByText(/here$/)).toBeNull();
  });

  it("keeps marks right after several shifted offsets", () => {
    const input = "{'a' 1 'b':[2 3,],}";
    const edits = [
      edit(1, 2, '"'),
      edit(3, 4, '"'),
      edit(4, 4, ":"),
      edit(6, 6, ","),
      edit(7, 8, '"'),
      edit(9, 10, '"'),
      edit(13, 13, ","),
      edit(15, 16, ""),
      edit(17, 18, ""),
    ];
    render(<RepairDiff input={input} edits={[...edits].reverse()} />);

    expect(source(pane("Original input"))).toBe(input);
    expect(source(pane("Proposed result"))).toBe(applySyntaxEdits(input, edits));
    expect(texts(pane("Proposed result"), "ins")).toEqual([
      '"',
      '"',
      ":",
      ",",
      '"',
      '"',
      ",",
    ]);
    expect(texts(pane("Original input"), "del")).toEqual([
      "'",
      "'",
      "'",
      "'",
      ",",
      ",",
    ]);
  });

  it("shows changed spaces and line breaks as symbols", () => {
    render(<RepairDiff input={"[1\t2]"} edits={[edit(2, 3, "\n ")]} />);

    expect(texts(pane("Original input"), "del")).toEqual(["⇥"]);
    expect(texts(pane("Proposed result"), "ins")).toEqual(["↵\n␠"]);
  });

  it("shows invisible characters as symbols, and names them in the list", () => {
    render(
      <RepairDiff
        input={"\ufeff[\u00a01]"}
        edits={[edit(0, 1, ""), edit(2, 3, " ")]}
      />,
    );

    expect(texts(pane("Original input"), "del")).toEqual(["[BOM]", "⍽"]);
    expect(texts(pane("Proposed result"), "ins")).toEqual(["␠"]);
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Removed a byte order mark at line 1, column 1",
      "Replaced a non-breaking space with a space at line 1, column 3",
    ]);
  });

  it.each(["__proto__", "constructor", "toString"])(
    "lists the changed text %s like any other",
    (word) => {
      const input = `{${word}:1}`;
      render(
        <RepairDiff
          input={input}
          edits={[edit(1, 1 + word.length, ""), edit(input.length, input.length, word)]}
        />,
      );

      expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        `Removed ${word} at line 1, column 2`,
        `Added ${word} at line 1, column ${String(input.length + 1)}`,
      ]);
    },
  );

  it("lists the changes in words and by position", () => {
    render(
      <RepairDiff
        input={"{\r\n 'a\" 1,}"}
        edits={[edit(4, 5, '"'), edit(7, 7, ":"), edit(9, 10, "")]}
      />,
    );

    expect(screen.getByText("3 syntax changes")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Replaced ' with \" at line 2, column 2",
      "Added : at line 2, column 5",
      "Removed , at line 2, column 7",
    ]);
  });
});

describe("RepairDiff on long text", () => {
  const lines = Array.from({ length: 5_000 }, (_, i) => `"line ${String(i)}",`);
  const input = `[\n${lines.join("\n")}\n"end" "x"]`;

  it("shows a change after 20,000 characters with its context", () => {
    const at = input.indexOf(' "x"');
    expect(at).toBeGreaterThan(20_000);
    render(<RepairDiff input={input} edits={[edit(at, at, ",")]} />);

    const result = pane("Proposed result");
    expect(texts(result, "ins")).toEqual([","]);
    expect(source(result)).toContain('"line 4997",');
    expect(source(result)).toContain('"end", "x"]');
    expect(source(result)).not.toContain('"line 4996",');
    expect(result).toHaveTextContent("… 4998 lines unchanged …");
  });

  it("merges close changes and counts the lines between far ones", () => {
    const starts = [10, 12, 100].map((i) => input.indexOf(`"line ${String(i)}"`));
    render(<RepairDiff input={input} edits={starts.map((at) => edit(at, at, " "))} />);

    const gaps = [...pane("Original input").querySelectorAll("[data-gap]")];
    expect(gaps.map((gap) => gap.textContent)).toEqual([
      "… 8 lines unchanged …",
      "… 81 lines unchanged …",
      "… 4897 lines unchanged …",
    ]);
  });

  it("counts characters when the unchanged part has no line break", () => {
    const flat = `[${"1,".repeat(30_000)}2 3]`;
    const at = flat.length - 3;
    render(<RepairDiff input={flat} edits={[edit(at, at, ",")]} />);

    expect(pane("Original input")).toHaveTextContent(/… \d+ characters unchanged …/);
    expect(source(pane("Original input")).length).toBeLessThan(500);
  });

  it("stays under 20,000 characters and says how many changes are hidden", () => {
    const dense = `[${'{"a":1,},\n'.repeat(4_000)}1]`;
    const edits = Array.from({ length: 4_000 }, (_, i) =>
      edit(i * 10 + 7, i * 10 + 8, ""),
    );
    render(<RepairDiff input={dense} edits={edits} />);

    for (const name of ["Original input", "Proposed result"] as const) {
      expect(pane(name).textContent.length).toBeLessThanOrEqual(20_000);
    }
    const shown = pane("Original input").querySelectorAll("del").length;
    expect(shown).toBeGreaterThan(100);
    expect(
      screen.getByText(
        `${String(4_000 - shown)} more changes are not shown. Accept applies all of them.`,
      ),
    ).toBeInTheDocument();
    // No hidden change may appear unmarked in the context of a shown one.
    expect(source(pane("Proposed result"))).not.toContain(",}");
    expect(screen.getAllByRole("listitem")).toHaveLength(20);
    expect(screen.getByText("4000 syntax changes")).toBeInTheDocument();
  });

  it("bounds one very large change", () => {
    const deep = "[".repeat(100_000);
    render(
      <RepairDiff
        input={deep}
        edits={[edit(deep.length, deep.length, "]".repeat(100_000))]}
      />,
    );

    expect(pane("Proposed result").textContent.length).toBeLessThanOrEqual(20_000);
  });
});
