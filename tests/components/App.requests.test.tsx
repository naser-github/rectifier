import "@testing-library/jest-dom/vitest";

import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  click,
  convertTo,
  FakeWorker,
  renderApp,
  setupAppTest,
  typeInput,
  upload,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const CSV_MESSAGE = "CSV requires an object or a non-empty array of objects.";
const download = () => screen.queryByRole("button", { name: "Download result" });
const resultTab = () => screen.getByRole("tab", { name: "Result" });

describe("App action errors", () => {
  it("shows a failed conversion without any result, also on the phone tabs", async () => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");

    await convertTo("CSV");

    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();
    expect(resultTab()).toBeEnabled();
    expect(resultTab()).toHaveAttribute("aria-selected", "true");
  });

  it("keeps the earlier result and removes the error before the next answer", async () => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");
    await click("Minify");

    await convertTo("CSV");
    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();
    expect(download()).toBeInTheDocument();

    FakeWorker.held = true;
    await click("Beautify");
    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
    expect(download()).toBeInTheDocument();
  });

  it.each(["typing", "Clear"])("removes the error at once on %s", async (change) => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");
    await convertTo("CSV");
    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();

    if (change === "typing") typeInput(container, "[1]");
    else await click("Clear input");

    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
  });
});

describe.each(["typing", "Clear"])("App late answers after %s", (change) => {
  it.each(["success", "failure"])("ignores a late %s", async (outcome) => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");
    FakeWorker.held = true;
    if (outcome === "success") await click("Minify");
    else await convertTo("CSV");

    if (change === "typing") typeInput(container, "[1]");
    else await click("Clear input");
    await FakeWorker.flush();

    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
    expect(download()).not.toBeInTheDocument();
  });
});
