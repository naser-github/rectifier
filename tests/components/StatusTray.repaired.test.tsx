import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StatusTray } from "../../src/components/errors/StatusTray";
import { TooltipProvider } from "../../src/components/ui/Tooltip";
import type { Diagnostic } from "../../src/domain/diagnostics";

const error = (line: number): Diagnostic => ({
  code: "json.made-up",
  message: `Made-up error ${String(line)}.`,
  explanation: "Why.",
  position: { offset: line, line, column: 1 },
  reliability: "confirmed",
  repairState: "likely",
  severity: "error",
});

const tray = (errors: readonly Diagnostic[], id = 1, blockedReason = "") => (
  <TooltipProvider>
    <StatusTray
      hasInput
      validationState="validated"
      errors={errors}
      hasUncertainErrors={false}
      sizeError={null}
      uploadError={null}
      onFocusLocation={() => undefined}
      repair={{ id, blockedReason, onUseAsInput }}
    />
  </TooltipProvider>
);

const onUseAsInput = vi.fn();
const click = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
};

describe("StatusTray after an accepted repair", () => {
  it("folds the errors into one message", () => {
    render(tray([error(1), error(2)]));

    expect(screen.getByRole("status").textContent).toBe(
      "Repaired. The fixed JSON is in Result. Your input still has 2 errors.",
    );
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("button", { name: "Go to error" })).toBeNull();
    click("Use as input");
    expect(onUseAsInput).toHaveBeenCalledOnce();
  });

  it("uses the singular for one error", () => {
    render(tray([error(1)]));

    expect(screen.getByRole("status").textContent).toContain("still has 1 error.");
  });

  it("shows the list on request and folds it again for a new repair", () => {
    const view = render(tray([error(1)]));

    click("Show errors");
    expect(screen.getAllByText("Fixed in Result")).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: "Go to error" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Hide errors" }).getAttribute("aria-expanded"),
    ).toBe("true");

    view.rerender(tray([error(1)], 2));
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("refuses a result that cannot become the input", () => {
    onUseAsInput.mockClear();
    // The tooltip with the reason measures itself; jsdom cannot.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    render(tray([error(1)], 1, "The result is not valid JSON. Fix it first."));

    const button = screen.getByRole("button", { name: "Use as input" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(onUseAsInput).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
