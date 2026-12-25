import "@testing-library/jest-dom/vitest";

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { click, renderApp, setupAppTest, upload } from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const rowTexts = (): string[] =>
  screen.queryAllByTestId("result-row").map((row) => row.textContent);

/** The text of each row without the toggle symbol and separators. */
const visibleRows = (): string[] =>
  rowTexts().map((text) => text.replace(/^[▼▶+−]/u, ""));

const open = async (input: string, view: string): Promise<void> => {
  const { container } = await renderApp();
  await upload(container, input);
  await click("Minify");
  await click(view);
  await waitFor(() => {
    expect(rowTexts().length).toBeGreaterThan(0);
  });
};

describe.each([
  ["tree view", ":"],
  ["object view", ""],
])("%s is exact", (view, separator) => {
  it("shows the same tokens, order and duplicate keys as Code view", async () => {
    await open(
      '{"b":12345678901234567890,"10":1.0,"a":1e400,"a":-0,"s":"\\u00e9\\/"}',
      view,
    );

    const member = (key: string, value: string) => `${key}${separator}${value}`;
    expect(visibleRows().slice(1)).toEqual([
      member("b", "12345678901234567890"),
      member("10", "1.0"),
      member("a", "1e400"),
      member("a", "-0"),
      member("s", '"\\u00e9\\/"'),
    ]);
  });

  it.each([
    ['{"a.b":{"x":1},"a":{"b":{"y":2}}}', ["x", "y"]],
    ['{"k":{"x":1},"k":{"y":2}}', ["x", "y"]],
  ])("opens and closes rows of %s independently", async (input, [first, second]) => {
    await open(input, view);
    const has = (key: string) =>
      visibleRows().some((row) => row.startsWith(`${key}${separator}`));

    // Toggles in document order: root, then the first container.
    const toggle = screen.getAllByRole("button", { name: /^Collapse / })[1];
    if (!toggle) throw new Error("toggle missing");
    fireEvent.click(toggle);

    expect(has(first ?? "")).toBe(false);
    expect(has(second ?? "")).toBe(true);
    expect(screen.getAllByRole("button", { name: /^Expand / })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /^Expand / }));
    expect(has(first ?? "")).toBe(true);
  });

  it("mounts a bounded number of rows", async () => {
    await open(`[${Array.from({ length: 5_000 }, () => "1").join(",")}]`, view);

    expect(rowTexts().length).toBeLessThanOrEqual(200);
  });
});
