import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MobileWorkspaceTabs } from "../../src/components/layout/MobileWorkspaceTabs";
import { TooltipProvider } from "../../src/components/ui/Tooltip";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MobileWorkspaceTabs without a result", () => {
  it("keeps a focusable, disabled Result tab that says why", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    const onTabChange = vi.fn();
    render(
      <TooltipProvider>
        <MobileWorkspaceTabs
          activeTab="input"
          onTabChange={onTabChange}
          hasResult={false}
        />
      </TooltipProvider>,
    );
    const tab = screen.getByRole("tab", { name: "Result" });
    expect(tab).toHaveAttribute("aria-disabled", "true");
    expect(tab).toHaveAttribute("aria-selected", "false");
    expect(tab).toHaveAttribute("tabindex", "0");

    fireEvent.click(tab);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Create a result first.",
    );
    expect(onTabChange).not.toHaveBeenCalled();
  });
});
