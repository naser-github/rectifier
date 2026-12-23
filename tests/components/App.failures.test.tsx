import "@testing-library/jest-dom/vitest";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { UNSUPPORTED_TYPE_MESSAGE } from "../../src/lib/files";
import { FILE_SIZE_LIMIT_MESSAGE } from "../../src/lib/size";
import {
  click,
  convertTo,
  editorView,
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
// jsdom cannot measure text; CodeMirror asks for it while a test waits
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const CHECK_FAILED =
  "JSON could not be checked. Edit or upload the input to try again.";
const STOPPED = "The background worker stopped. Try again.";
const UNREADABLE = "The file could not be read. Select it again.";

const tray = () => screen.getByRole("region", { name: "Validation status" });
const inputText = (container: HTMLElement) =>
  editorView(container).state.doc.toString();
const resultText = (container: HTMLElement) =>
  editorView(container, 1).state.doc.toString();
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const pick = async (
  container: HTMLElement,
  which: "input" | "schema",
  file: File,
): Promise<void> => {
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
  const target = inputs[which === "input" ? 0 : 1];
  if (!target) throw new Error("file input missing");
  await act(async () => {
    fireEvent.change(target, { target: { files: [file] } });
    await Promise.resolve();
  });
};

const textFile = () => new File(["a"], "notes.txt");
const largeFile = () =>
  Object.defineProperty(new File(["{}"], "big.json"), "size", {
    value: 10.5 * 1024 * 1024,
  });
const unreadableFile = () =>
  Object.assign(new File(["{}"], "a.json"), {
    text: () => Promise.reject(new Error("NotReadableError")),
  });

const REJECTED = [
  [".txt", textFile, UNSUPPORTED_TYPE_MESSAGE],
  ["10.5 MB", largeFile, FILE_SIZE_LIMIT_MESSAGE],
  ["unreadable", unreadableFile, UNREADABLE],
] as const;

describe("rejected uploads", () => {
  it.each(REJECTED)(
    "shows the message of a %s file and keeps the input",
    async (_name, file, message) => {
      const { container } = await renderApp();
      const before = inputText(container);

      await pick(container, "input", file());

      expect(tray()).toHaveTextContent(message);
      expect(inputText(container)).toBe(before);
    },
  );

  it.each(REJECTED)(
    "shows the message of a %s schema",
    async (_name, file, message) => {
      const { container } = await renderApp();
      await click("Schema");

      await pick(container, "schema", file());

      expect(tray()).toHaveTextContent(message);
    },
  );

  it("removes the message with the next input", async () => {
    const { container } = await renderApp();
    await pick(container, "input", textFile());

    await upload(container, "[1]");

    expect(tray()).not.toHaveTextContent(UNSUPPORTED_TYPE_MESSAGE);
  });
});

describe("worker crash while the input is checked", () => {
  const crashDuringCheck = async () => {
    const view = await renderApp();
    FakeWorker.held = true;
    await upload(view.container, "[1,2]");
    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();
    return view;
  };

  it("shows the failure in the panel and the tray", async () => {
    await crashDuringCheck();

    expect(tray()).toHaveTextContent(CHECK_FAILED);
    expect(screen.getByText("Check failed")).toBeInTheDocument();
    expect(screen.queryByText("Checking JSON…")).not.toBeInTheDocument();
  });

  it.each(["Beautify", "Minify", "Convert", "Repair JSON"])(
    "gives the failure as the reason why %s is disabled",
    async (name) => {
      await crashDuringCheck();

      const wrapper = screen.getByText(name, { selector: "button" }).parentElement;
      if (!wrapper) throw new Error("no wrapper");
      act(() => {
        wrapper.focus();
      });

      expect(await screen.findByRole("tooltip")).toHaveTextContent(CHECK_FAILED);
    },
  );

  it("gives the failure as the reason why Check Schema is disabled", async () => {
    await crashDuringCheck();
    await click("Schema");

    const wrapper = screen.getByText("Check Schema").parentElement;
    if (!wrapper) throw new Error("no wrapper");
    act(() => {
      wrapper.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(CHECK_FAILED);
  });

  it("runs the next valid action without a reload", async () => {
    const { container } = await crashDuringCheck();

    await upload(container, "[3]");
    await click("Minify");

    expect(resultText(container)).toBe("[3]");
    expect(tray()).toHaveTextContent("JSON is valid");
  });
});

describe("worker crash after the input was checked", () => {
  it("gives the new worker the current source", async () => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");

    await FakeWorker.crash();
    await click("Minify");

    expect(FakeWorker.instances).toHaveLength(2);
    expect(resultText(container)).toBe("[1,2]");
  });

  it("ends a running action with an error; the next one works", async () => {
    const { container } = await renderApp();
    await upload(container, "[1,2]");
    FakeWorker.held = true;
    await click("Minify");

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.getByRole("alert")).toHaveTextContent(STOPPED);
    await click("Minify");
    expect(resultText(container)).toBe("[1,2]");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ends a running repair analysis", async () => {
    const { container } = await renderApp();
    await upload(container, '{"a":1,}');
    FakeWorker.held = true;
    await click("Repair JSON");

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.getByRole("alert")).toHaveTextContent(STOPPED);
    await click("Repair JSON");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("ends a running repair check", async () => {
    const { container } = await renderApp();
    await upload(container, '{"a":1,}');
    await click("Repair JSON");
    FakeWorker.held = true;
    await click(/accept/i);

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(STOPPED);
  });

  it("ends a running schema check", async () => {
    await renderApp();
    await click("Schema");
    fireEvent.change(screen.getByPlaceholderText(/paste or upload a json schema/i), {
      target: { value: "{}" },
    });
    FakeWorker.held = true;
    await click("Check Schema");

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.getByRole("alert")).toHaveTextContent(STOPPED);
    await click("Check Schema");
    expect(screen.getByText("JSON is valid against the schema.")).toBeInTheDocument();
  });

  it("ends a view that was building; the next result builds it", async () => {
    await renderApp();
    await click("Minify");
    FakeWorker.held = true;
    await click("tree view");

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.queryByText("Building view…")).not.toBeInTheDocument();
    expect(screen.getByText(STOPPED)).toBeInTheDocument();
    await click("Minify");

    await waitFor(() => {
      expect(screen.queryByText(STOPPED)).not.toBeInTheDocument();
    });
    expect((await screen.findAllByTestId("result-row")).length).toBeGreaterThan(0);
  });

  it("ends a running check of an edited result", async () => {
    const { container } = await renderApp();
    await click("Minify");
    FakeWorker.held = true;
    const editor = editorView(container, 1);
    act(() => {
      editor.dispatch({ changes: { from: editor.state.doc.length, insert: " " } });
    });

    await FakeWorker.crash();
    FakeWorker.held = false;
    await FakeWorker.flush();

    expect(screen.getByRole("alert")).toHaveTextContent(STOPPED);
    act(() => {
      editor.dispatch({ changes: { from: editor.state.doc.length, insert: " " } });
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("keeps a typed input that was not sent yet", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");
    typeInput(container, "[2]");

    await FakeWorker.crash();

    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
    await convertTo("YAML");
    expect(resultText(container)).toContain("- 2");
  });

  it("does not disable the actions", async () => {
    const { container } = await renderApp();
    await upload(container, "[1]");

    await FakeWorker.crash();

    expect(button("Minify")).toBeEnabled();
    expect(tray()).toHaveTextContent("JSON is valid");
  });
});
