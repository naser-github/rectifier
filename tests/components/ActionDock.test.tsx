import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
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

const button = (name: string) => screen.getByRole("button", { name });
const csvOf = (input: string) => ({ ...valid, input });

describe("ActionDock conversions", () => {
  it("offers three direct buttons", () => {
    render(dock(valid));

    for (const format of ["YAML", "XML", "CSV"]) {
      expect(button(`Convert to ${format}`)).toBeEnabled();
    }
    expect(screen.queryByRole("button", { name: "Convert" })).toBeNull();
  });

  it.each(['[{"a":1}]', ' \n [ \n {"a":1}]'])("offers CSV for %s", (input) => {
    render(dock(csvOf(input)));

    expect(button("Convert to CSV")).toBeEnabled();
  });

  it.each(["[]", "[1]", '"text"', "12", "null"])("refuses CSV for %s", (input) => {
    render(dock(csvOf(input)));

    expect(button("Convert to CSV")).toHaveAttribute("aria-disabled", "true");
    expect(button("Convert to YAML")).toBeEnabled();
  });
});

describe("ActionDock state", () => {
  it.each([
    ["Waiting for input", INITIAL_WORKSPACE_STATE],
    ["Ready", valid],
    ["Fix by hand", { ...valid, diagnostics: [error] }],
  ])("says %s", (label, state) => {
    render(dock(state));

    expect(screen.getByText(label)).toBeInTheDocument();
  });
});

describe("ActionDock disabled actions", () => {
  it("exposes one button per disabled action", () => {
    render(dock(INITIAL_WORKSPACE_STATE));

    for (const name of [
      "Beautify",
      "Minify",
      "Convert to YAML",
      "Convert to CSV",
      "Repair JSON",
    ]) {
      const controls = screen.getAllByRole("button", { name });
      expect(controls).toHaveLength(1);
      expect(controls[0]).toHaveAttribute("aria-disabled", "true");
    }
  });
});
