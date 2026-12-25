import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ActionDock } from "../../src/components/actions/ActionDock";
import { TooltipProvider } from "../../src/components/ui/Tooltip";
import type { Diagnostic } from "../../src/domain/diagnostics";
import {
  INITIAL_WORKSPACE_STATE,
  type WorkspaceState,
} from "../../src/domain/workspace";

const valid: WorkspaceState = {
  ...INITIAL_WORKSPACE_STATE,
  input: '{"a":1}',
  validationState: "validated",
};

const error: Diagnostic = {
  code: "test-error",
  message: "Test error",
  position: { offset: 0, line: 1, column: 1 },
  reliability: "confirmed",
  repairState: "not-applicable",
  severity: "error",
};

const dock = (state: WorkspaceState) => (
  <TooltipProvider>
    <ActionDock
      state={state}
      onBeautify={vi.fn()}
      onMinify={vi.fn()}
      onConvertToYaml={vi.fn()}
      onConvertToXml={vi.fn()}
      onConvertToCsv={vi.fn()}
      onRepair={vi.fn()}
    />
  </TooltipProvider>
);

const convert = () => screen.getByRole("button", { name: "Convert" });
const yaml = () => screen.queryByRole("button", { name: "Convert to YAML" });

describe("ActionDock Convert menu", () => {
  it.each(["Convert", "Convert to XML"])(
    "closes on Escape from %s and returns focus to Convert",
    (from) => {
      render(dock(valid));
      fireEvent.click(convert());
      expect(convert()).toHaveAttribute("aria-expanded", "true");
      const target = screen.getByRole("button", { name: from });
      target.focus();

      fireEvent.keyDown(target, { key: "Escape" });

      expect(yaml()).not.toBeInTheDocument();
      expect(convert()).toHaveFocus();
      expect(convert()).toHaveAttribute("aria-expanded", "false");
    },
  );

  it("closes on Escape when nothing has focus", () => {
    render(dock(valid));
    fireEvent.click(convert());

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(yaml()).not.toBeInTheDocument();
    expect(convert()).toHaveFocus();
  });

  it("leaves Escape pressed elsewhere alone", () => {
    render(
      <>
        <input aria-label="elsewhere" />
        {dock(valid)}
      </>,
    );
    fireEvent.click(convert());

    fireEvent.keyDown(screen.getByLabelText("elsewhere"), { key: "Escape" });

    expect(yaml()).toBeInTheDocument();
  });

  it("closes when the input becomes invalid and stays closed", () => {
    const view = render(dock(valid));
    fireEvent.click(convert());

    view.rerender(dock({ ...valid, diagnostics: [error] }));
    expect(yaml()).not.toBeInTheDocument();

    view.rerender(dock(valid));
    expect(yaml()).not.toBeInTheDocument();
  });
});

describe("ActionDock disabled actions", () => {
  it("exposes one button per disabled action", () => {
    render(dock(INITIAL_WORKSPACE_STATE));

    for (const name of ["Beautify", "Minify", "Convert", "Repair JSON"]) {
      const controls = screen.getAllByRole("button", { name });
      expect(controls).toHaveLength(1);
      expect(controls[0]).toHaveAttribute("aria-disabled", "true");
    }
  });
});

describe("ActionDock after a conversion is chosen", () => {
  it.each(["YAML", "XML", "CSV"])("returns focus to Convert after %s", (format) => {
    render(dock(valid));
    fireEvent.click(convert());
    const choice = screen.getByRole("button", { name: `Convert to ${format}` });
    choice.focus();

    fireEvent.click(choice);

    expect(convert()).toHaveFocus();
  });
});
