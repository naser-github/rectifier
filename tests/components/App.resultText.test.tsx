import "@testing-library/jest-dom/vitest";

import { act, screen } from "@testing-library/react";
import Papa from "papaparse";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  click,
  convertTo,
  editorView,
  FakeWorker,
  renderApp,
  setupAppTest,
  upload,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const writeText = vi.fn((text: string) => Promise.resolve(void text));
const blobs: Blob[] = [];

beforeEach(() => {
  blobs.length = 0;
  writeText.mockClear();
  Object.assign(navigator, { clipboard: { writeText } });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  URL.createObjectURL = (blob: Blob | MediaSource): string => {
    blobs.push(blob as Blob);
    return "blob:result";
  };
  URL.revokeObjectURL = () => undefined;
});

const resultText = (container: HTMLElement): string =>
  editorView(container, 1).state.doc.toString();

/** Replaces `find` in the result editor, as typing would. */
const editResult = async (
  container: HTMLElement,
  find: string,
  insert: string,
): Promise<void> => {
  const view = editorView(container, 1);
  const from = view.state.doc.toString().indexOf(find);
  expect(from).toBeGreaterThanOrEqual(0);
  await act(async () => {
    view.dispatch({ changes: { from, to: from + find.length, insert } });
    await Promise.resolve();
  });
};

const copied = async (): Promise<string | undefined> => {
  await click("Copy result");
  return writeText.mock.lastCall?.[0];
};

const downloaded = async (): Promise<string> => {
  await click("Download result");
  const blob = blobs.at(-1);
  if (!blob) throw new Error("nothing downloaded");
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.readAsText(blob);
  });
};

const INVALID = "Edited result is invalid JSON.";

describe("the visible result text is the result", () => {
  it("copies an invalid edit and Beautify restores valid text", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");
    await click("Beautify");
    const valid = resultText(container);

    await editResult(container, "1", "1,");

    expect(screen.getByRole("alert")).toHaveTextContent(INVALID);
    expect(await copied()).toBe(resultText(container));
    expect(await downloaded()).toBe(resultText(container));

    await click("Beautify");
    expect(resultText(container)).toBe(valid);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the last valid JSON for Tree while the edit is invalid", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");
    await click("Minify");
    await editResult(container, "1", "77");
    await editResult(container, "]", "");

    await click("tree view");

    expect(screen.getByText("77")).toBeInTheDocument();
  });

  describe.each(["tree view", "object view"])("converting from %s", (view) => {
    it.each([
      ["YAML", "name: a", "yaml"],
      ["XML", "<name>a</name>", "xml"],
      ["CSV", "name\na", "csv"],
    ] as const)("shows editable %s text", async (format, expected, extension) => {
      const { container } = await renderApp();
      await upload(container, '{"name":"a"}');
      await click("Minify");
      await click(view);

      await convertTo(format);

      expect(resultText(container)).toContain(expected);
      expect(editorView(container, 1).contentDOM).toHaveAttribute(
        "contenteditable",
        "true",
      );
      await editResult(container, "a", "edited-");
      const visible = resultText(container);
      expect(visible).toContain("edited-");
      expect(await copied()).toBe(visible);
      expect(await downloaded()).toBe(visible);
      expect(blobs).toHaveLength(1);
      expect(extension).toBe(format.toLowerCase());
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it.each(["Minify", "Beautify", "YAML"] as const)(
    "a late edit check does not replace the answer of %s",
    async (action) => {
      const { container } = await renderApp();
      await upload(container, '{"n":[1]}');
      await click("Minify");

      FakeWorker.held = true;
      if (action === "YAML") await convertTo("YAML");
      else await click(action);
      await editResult(container, "1", "999");
      await FakeWorker.flush();

      expect(resultText(container)).not.toContain("999");
      expect(await copied()).toBe(resultText(container));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("keeps CR, LF and CRLF inside CSV cells", async () => {
    const { container } = await renderApp();
    const row = { cr: "a\rb", lf: "c\nd", crlf: "e\r\nf", other: "x" };
    await upload(container, JSON.stringify([row]));
    await convertTo("CSV");

    await editResult(container, ",x", ",y");

    const expected = [{ ...row, other: "y" }];
    for (const text of [await copied(), await downloaded()]) {
      expect(Papa.parse(text ?? "", { header: true, newline: "\n" }).data).toEqual(
        expected,
      );
    }
  });
});

describe("worker refusals", () => {
  const deep = '{"a":'.repeat(8_000) + "1" + "}".repeat(8_000);

  it.each([
    ["output too large", deep, "Beautify", /more than 50 MB/u],
    ["a duplicate key", '{"a":1,"a":2}', "YAML", /key "a" more than once/u],
    ["1e400 in YAML", '{"n":1e400}', "YAML", /1e400 is too large/u],
    ["a character XML cannot hold", '{"a":"\\u0000"}', "XML", /U\+0000/u],
  ] as const)(
    "shows %s and keeps the previous result",
    async (_name, input, action, message) => {
      const { container } = await renderApp();
      await upload(container, input);
      await click("Minify");
      const previous = resultText(container);

      if (action === "Beautify") await click(action);
      else await convertTo(action);

      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(resultText(container)).toBe(previous);
    },
  );
});
