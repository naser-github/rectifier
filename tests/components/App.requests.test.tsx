import "@testing-library/jest-dom/vitest";

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  click,
  convertTo,
  FakeWorker,
  renderApp,
  setupAppTest,
  typeInput,
  upload,
  control,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const CSV_MESSAGE = "CSV requires an object or a non-empty array of objects.";
const download = () => control("Download result");
const resultTab = () => screen.getByRole("tab", { name: "Result" });

describe("App action errors", () => {
  it("shows a failed conversion without any result", async () => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');

    await convertTo("CSV");

    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();
    expect(resultTab()).toBeEnabled();
  });

  it("keeps the earlier result and removes the error before the next answer", async () => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');
    await click("Minify");

    await convertTo("CSV");
    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();
    expect(download()).toBeEnabled();

    FakeWorker.held = true;
    await click("Beautify");
    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
    expect(download()).toBeEnabled();
  });

  it.each(["typing", "Clear"])("removes the error at once on %s", async (change) => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');
    await convertTo("CSV");
    expect(screen.getByText(CSV_MESSAGE)).toBeInTheDocument();

    if (change === "typing") typeInput(container, "[1]");
    else await click("Clear input");

    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
  });
});

describe("App on phones", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  it("opens the Result tab and focuses it after a successful action", async () => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');

    await click("Minify");

    expect(resultTab()).toHaveAttribute("aria-selected", "true");
    expect(resultTab()).toHaveFocus();
  });

  it("stays on the Input tab and shows the error beside the actions", async () => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');

    await convertTo("CSV");

    expect(resultTab()).toHaveAttribute("aria-selected", "false");
    const actions = screen.getByRole("heading", { name: "Actions" });
    expect(actions.closest("section")?.parentElement).toHaveTextContent(CSV_MESSAGE);
  });

  it("does not open Result for an answer to input that has changed", async () => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');
    FakeWorker.held = true;
    await click("Minify");

    typeInput(container, "[1]");
    await FakeWorker.flush();

    expect(resultTab()).toHaveAttribute("aria-selected", "false");
  });
});

describe.each(["typing", "Clear"])("App late answers after %s", (change) => {
  it.each(["success", "failure"])("ignores a late %s", async (outcome) => {
    const { container } = await renderApp();
    await upload(container, '[{"a":1},2]');
    FakeWorker.held = true;
    if (outcome === "success") await click("Minify");
    else await convertTo("CSV");

    if (change === "typing") typeInput(container, "[1]");
    else await click("Clear input");
    await FakeWorker.flush();

    expect(screen.queryByText(CSV_MESSAGE)).not.toBeInTheDocument();
    expect(download()).toBeDisabled();
  });
});
