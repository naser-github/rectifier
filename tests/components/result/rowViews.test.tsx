import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ObjectResultView } from "../../../src/components/result/ObjectResultView";
import { TreeResultView } from "../../../src/components/result/TreeResultView";
import { readJson } from "../../../src/engine/json/reader";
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
    ['{"a":{"b":1,"c":2}}', "{…}"],
    ['{"a":[1,2]}', "[…]"],
  ])("collapses %s to %s and nothing else", (json, text) => {
    render(<View rows={rowsOf(json)} />);

    const nested = screen.getAllByRole("button", { name: "Collapse" })[1];
    if (!nested) throw new Error("missing toggle");
    fireEvent.click(nested);

    expect(screen.getByText(text)).toHaveTextContent(text);
    expect(screen.queryByText(/item/)).not.toBeInTheDocument();
  });

  it("uses taller rows on phones", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));

    const { container } = render(<View rows={rowsOf('{"a":1}')} />);

    expect(container.querySelector("[style]")?.getAttribute("style")).toContain("80px");
  });
});
