import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ObjectResultView } from "../../../src/components/result/ObjectResultView";
import { TreeResultView } from "../../../src/components/result/TreeResultView";
import { readJson } from "../../../src/engine/json/reader";
import type { TreeRow } from "../../../src/domain/tree";
import { buildTreeRows } from "../../../src/engine/json/rows";

const rowsOf = (json: string) => {
  const read = readJson(json);
  if (!read.ok) throw new Error("invalid fixture");
  return buildTreeRows(read.root);
};

const VIEWS = [
  ["Tree", TreeResultView],
  ["Object", ObjectResultView],
] as const;

describe.each(VIEWS)("%s view", (_, View) => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows an empty key as "", but not for the root', () => {
    render(<View rows={rowsOf('{"":1}')} />);

    expect(screen.getAllByText('""', { exact: false })).toHaveLength(1);
  });

  it.each([
    ['{"a":{"b":1,"c":2}}', "{…}", "object · 2 keys"],
    ['{"a":[1,2]}', "[…]", "array · 2 items"],
  ])("collapses %s and nothing else", (json, short, summary) => {
    // Object cards name what they hold; Tree rows show brackets.
    const text = View === ObjectResultView ? summary : short;
    render(<View rows={rowsOf(json)} />);

    const nested = screen.getAllByRole("button", { name: /^Collapse / })[1];
    if (!nested) throw new Error("missing toggle");
    fireEvent.click(nested);

    expect(screen.getByText(text)).toHaveTextContent(text);
    // Only the root and "a" are left.
    expect(screen.getAllByTestId("result-row")).toHaveLength(2);
  });

  it("uses taller rows on phones", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));

    const { container } = render(<View rows={rowsOf('{"a":1}')} />);

    expect(container.querySelector("[style]")?.getAttribute("style")).toContain("80px");
  });

  it("names each toggle with its key and says whether it is open", () => {
    render(<View rows={rowsOf('{"name":{"b":1}}')} />);

    expect(screen.getByRole("button", { name: "Collapse root" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Collapse name" }));
    expect(screen.getByRole("button", { name: "Expand name" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("cuts a string over 500 characters and shows all of it on request", () => {
    const long = `${"a".repeat(500)}${"b".repeat(100)}`;
    render(<View rows={rowsOf(JSON.stringify({ k: long }))} />);
    const row = () => screen.getAllByTestId("result-row")[1];

    expect(row()).toHaveTextContent(`"${"a".repeat(500)}… (600 characters)`);
    expect(row()).not.toHaveTextContent("b".repeat(100));

    const show = screen.getByRole("button", { name: "Show all k" });
    expect(show).toHaveTextContent("Show all");
    expect(show).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(show);
    expect(row()).toHaveTextContent(`"${long}"`);

    fireEvent.click(screen.getByRole("button", { name: "Show less k" }));
    expect(row()).not.toHaveTextContent("b".repeat(100));
  });

  it("does not cut a string of exactly 500 characters", () => {
    render(<View rows={rowsOf(JSON.stringify("a".repeat(500)))} />);

    expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  });

  it("stops indenting after 12 levels and writes the level instead", () => {
    render(<View rows={rowsOf("[".repeat(20) + "]".repeat(20))} />);
    const rows = screen.getAllByTestId("result-row");
    const indent = (depth: number) =>
      rows[depth]?.querySelector<HTMLElement>("[data-indent]")?.dataset.indent;

    expect(indent(11)).toBe("11");
    expect(indent(12)).toBe("12");
    expect(indent(19)).toBe("12");
    expect(rows[12]).not.toHaveTextContent("Level");
    expect(rows[13]).toHaveTextContent("Level 13");
    expect(rows[19]).toHaveTextContent("Level 19");
  });

  it("sizes each row by what it measures", () => {
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(100);

    const { container } = render(<View rows={rowsOf('{"a":1}')} />);

    expect(container.querySelector("[style]")?.getAttribute("style")).toContain(
      "200px",
    );
    height.mockRestore();
  });

  it("shows only as many rows as a browser can scroll, and says so", () => {
    const rows: TreeRow[] = Array.from({ length: 1_100_000 }, (_, index) => ({
      depth: 0,
      key: "",
      value: "1",
      kind: "value",
      childCount: 0,
      end: index + 1,
    }));

    const { container } = render(<View rows={rows} />);

    expect(
      screen.getByText(
        "Showing the first 1,031,250 of 1,100,000 rows. Use Code view or Download to see all.",
      ),
    ).toBeInTheDocument();
    const inner = container.querySelector<HTMLElement>("[style]");
    expect(inner?.style.height).toBe("33000000px");
  });

  it("shows fewer rows when some of them are taller than one line", () => {
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(1_000);
    const rows: TreeRow[] = Array.from({ length: 1_100_000 }, (_, index) => ({
      depth: 0,
      key: "",
      value: "1",
      kind: "value",
      childCount: 0,
      end: index + 1,
    }));

    const { container } = render(<View rows={rows} />);

    const inner = container.querySelector<HTMLElement>("[style]");
    expect(parseFloat(inner?.style.height ?? "")).toBeLessThanOrEqual(33_000_000);
    expect(screen.getByText(/Showing the first 1,0/)).toBeInTheDocument();
    height.mockRestore();
  });

  it("says nothing about a cap when every row fits", () => {
    render(<View rows={rowsOf("[1,2]")} />);

    expect(screen.queryByText(/Showing the first/)).not.toBeInTheDocument();
  });
});
