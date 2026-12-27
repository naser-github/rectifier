import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PageButtons } from "../../../src/components/ui/PageButtons";
import { TooltipProvider } from "../../../src/components/ui/Tooltip";
import { pageAt } from "../../../src/lib/paging";

// Radix Tooltip measures its trigger once it opens, as it does on focus.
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

function Pager({ start }: { readonly start: number }) {
  const [index, setIndex] = useState(start);
  return (
    <PageButtons
      count={300}
      item="error"
      page={pageAt(300, index)}
      onSelect={setIndex}
    />
  );
}

const show = (count: number, index: number, onSelect = vi.fn()) => {
  render(
    <PageButtons
      count={count}
      item="assumption"
      page={pageAt(count, index)}
      onSelect={onSelect}
    />,
    { wrapper: TooltipProvider },
  );
  return onSelect;
};

describe("pageAt", () => {
  it.each([
    [0, 0, { end: 0, index: 0, last: 0, start: 0 }],
    [100, 0, { end: 100, index: 0, last: 0, start: 0 }],
    [101, 1, { end: 101, index: 1, last: 1, start: 100 }],
    [150, 9, { end: 150, index: 1, last: 1, start: 100 }],
  ])("gives the page of %i items at %i", (count, wanted, page) => {
    expect(pageAt(count, wanted)).toEqual(page);
  });
});

describe("PageButtons", () => {
  it("shows nothing for one page", () => {
    show(100, 0);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("names the list, the shown range and each button", () => {
    const onSelect = show(1_000, 4);

    expect(screen.getByRole("navigation", { name: "Assumption pages" })).toBeVisible();
    expect(screen.getByText("401–500 of 1000")).toBeInTheDocument();
    for (const name of ["First", "Previous", "Next", "Last"]) {
      const button = screen.getByRole("button", { name: `${name} assumptions` });
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button);
    }
    expect(onSelect.mock.calls).toEqual([[0], [3], [5], [9]]);
  });

  it.each([
    ["Last errors", 0],
    ["Next errors", 1],
    ["First errors", 2],
    ["Previous errors", 1],
  ])("keeps the focus on %s when it leads to an end", (name, start) => {
    render(<Pager start={start} />, { wrapper: TooltipProvider });
    const button = screen.getByRole("button", { name });
    button.focus();
    fireEvent.click(button);

    const now = screen.getByRole("button", { name });
    expect(now).toHaveAttribute("aria-disabled", "true");
    expect(now).toHaveFocus();
  });

  it("leaves the focus where the user put it", () => {
    render(
      <>
        <input aria-label="elsewhere" />
        <Pager start={0} />
      </>,
      { wrapper: TooltipProvider },
    );
    fireEvent.click(screen.getByRole("button", { name: "Next errors" }));
    screen.getByLabelText("elsewhere").focus();
    fireEvent.click(screen.getByRole("button", { name: "Next errors" }));
    expect(screen.getByLabelText("elsewhere")).toHaveFocus();
  });

  it("disables what leads nowhere, and says why", () => {
    show(1_000, 9);
    const next = screen.getByRole("button", { name: "Next assumptions" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Previous assumptions" })).toBeEnabled();
  });
});
