import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { get, set } from "idb-keyval";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../src/app/App";
import {
  click,
  convertTo,
  editorView,
  renderApp,
  setupAppTest,
  typeInput,
  control,
} from "../helpers/appHarness";

const store = vi.hoisted(() => new Map<string, unknown>());

vi.mock("idb-keyval", () => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn((key: string) => {
    store.delete(key);
    return Promise.resolve();
  }),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const KEY = "rectifier-workspace";

beforeEach(() => {
  store.clear();
  vi.mocked(get).mockReset();
  vi.mocked(get).mockImplementation((key) => Promise.resolve(store.get(key as string)));
  vi.mocked(set).mockReset();
  vi.mocked(set).mockImplementation((key, value) => {
    store.set(key as string, value);
    return Promise.resolve();
  });
  // Node's own `localStorage` global hides the jsdom one
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
});

const sleep = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
/** Longer than the 1.5 s save delay. */
const waitPastSaveDelay = () => sleep(1_700);

const reload = async () => {
  cleanup();
  const view = render(<App />);
  await sleep(50);
  return view;
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const inputText = (container: HTMLElement) =>
  editorView(container).state.doc.toString();
const resultText = (container: HTMLElement) =>
  editorView(container, 1).state.doc.toString();
const tray = () => screen.getByRole("region", { name: "Validation status" });
const button = (name: string) => control(name);
const schemaBox = () =>
  screen.getByPlaceholderText<HTMLTextAreaElement>(/paste or upload a json schema/i);
const typeSchema = (text: string) => {
  fireEvent.change(schemaBox(), { target: { value: text } });
};

/** Picks a file whose content arrives only when the test says so. */
const pickFile = (container: HTMLElement, which: "input" | "schema") => {
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
  // The schema drawer comes after the input file control
  const target = inputs[which === "input" ? 0 : 1];
  if (!target) throw new Error("file input missing");
  const content = deferred<string>();
  const file = Object.assign(new File(["x"], "a.json"), {
    text: () => content.promise,
  });
  fireEvent.change(target, { target: { files: [file] } });
  return async (text: string): Promise<void> => {
    await act(async () => {
      content.resolve(text);
      await content.promise;
    });
  };
};

describe("first visit and reload", () => {
  it("validates the sample, so the format actions are enabled", async () => {
    await renderApp();

    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
    for (const name of ["Beautify", "Minify", "Convert to YAML"]) {
      expect(button(name)).toBeEnabled();
    }
  });

  it("validates a restored workspace, so Minify gives a new result", async () => {
    store.set(KEY, { input: '{ "a": 1 }' });
    const view = await reload();

    await click("Minify");

    await waitFor(() => {
      expect(resultText(view.container)).toBe('{"a":1}');
    });
  });

  it.each(["YAML", "XML", "CSV"] as const)("restores a %s result", async (format) => {
    const { container } = await renderApp();
    await convertTo(format);
    await waitFor(() => {
      expect(container.querySelectorAll(".cm-editor")).toHaveLength(2);
    });
    const shown = resultText(container);
    await waitPastSaveDelay();

    const view = await reload();

    expect(resultText(view.container)).toBe(shown);
  });

  it("restores schema text without a verdict", async () => {
    await renderApp();
    await click("Schema");
    typeSchema('{"type":"object"}');
    await click("Check Schema");
    expect(screen.getByText("JSON is valid against the schema.")).toBeVisible();
    await waitPastSaveDelay();

    await reload();
    await click("Schema");

    expect(schemaBox().value).toBe('{"type":"object"}');
    expect(screen.getByText("Not checked yet.")).toBeVisible();
    expect(screen.queryByText("JSON is valid against the schema.")).toBeNull();
  });

  it("restores an invalid edited result as text; Tree asks for a fix", async () => {
    const { container } = await renderApp();
    await click("Beautify");
    await waitFor(() => {
      expect(container.querySelectorAll(".cm-editor")).toHaveLength(2);
    });
    const result = editorView(container, 1);
    act(() => {
      result.dispatch({ changes: { from: 0, to: 1, insert: "" } });
    });
    const broken = resultText(container);
    await waitPastSaveDelay();

    const view = await reload();

    expect(resultText(view.container)).toBe(broken);
    expect(screen.getByRole("alert")).toHaveTextContent("invalid JSON");
    await click("tree view");
    expect(screen.getByText("Fix the JSON in Code view first.")).toBeVisible();
  });

  it("saves only durable data", async () => {
    await renderApp();
    await click("Minify");
    await waitPastSaveDelay();

    const saved = store.get(KEY) as Record<string, unknown>;
    expect(Object.keys(saved).sort()).toEqual([
      "input",
      "isCleared",
      "isExample",
      "result",
      "schemaText",
    ]);
    expect(Object.keys(saved.result as object).sort()).toEqual([
      "action",
      "format",
      "text",
    ]);
  });

  it.each([
    ["a string", "junk"],
    ["a number as input", { input: 5 }],
    ["null", null],
  ])("ignores a broken record: %s", async (_, record) => {
    store.set(KEY, record);
    const view = await reload();

    expect(inputText(view.container)).toContain('"John"');
  });

  it("drops broken parts of an old record and keeps the input", async () => {
    store.set(KEY, {
      input: "[1]",
      revision: 9,
      validationState: "validating",
      diagnostics: "junk",
      result: { format: "pdf", text: 3 },
      schemaText: 7,
    });
    const view = await reload();

    expect(inputText(view.container)).toBe("[1]");
    expect(screen.getByText("No result yet")).toBeVisible();
    expect(button("Minify")).toBeEnabled();
  });
});

describe("a failed storage read", () => {
  const record = { input: '{"saved":true}' };

  it("leaves the saved record alone until a real edit", async () => {
    store.set(KEY, record);
    vi.mocked(get).mockRejectedValueOnce(new Error("no storage"));
    const { container } = await renderApp();
    await click("Minify");
    await waitPastSaveDelay();

    expect(set).not.toHaveBeenCalled();
    expect(store.get(KEY)).toBe(record);

    typeInput(container, "[2]");
    await waitPastSaveDelay();
    expect(store.get(KEY)).toMatchObject({ input: "[2]" });
  });
});

describe("a slow storage read", () => {
  const record = { input: '{"saved":true}', schemaText: '{"type":"object"}' };
  const slowRead = async () => {
    const read = deferred<unknown>();
    vi.mocked(get).mockImplementationOnce(() => read.promise);
    const view = await reload();
    const finish = async () => {
      await act(async () => {
        read.resolve(record);
        await read.promise;
      });
      await sleep(20);
    };
    return { ...view, finish };
  };

  it("keeps newer typing and still restores the schema", async () => {
    const { container, finish } = await slowRead();
    typeInput(container, "[1]");
    await finish();

    expect(inputText(container)).toBe("[1]");
    await click("Schema");
    expect(schemaBox().value).toBe(record.schemaText);
  });

  it("keeps a newer Clear", async () => {
    const { container, finish } = await slowRead();
    await click("Clear input");
    await finish();

    expect(inputText(container)).toBe("");
  });

  it("keeps a newer upload", async () => {
    const { container, finish } = await slowRead();
    await pickFile(container, "input")("[3]");
    await finish();

    expect(inputText(container)).toBe("[3]");
  });

  it("keeps newer schema text and restores the input", async () => {
    const { container, finish } = await slowRead();
    await click("Schema");
    typeSchema('{"type":"array"}');
    await finish();

    expect(schemaBox().value).toBe('{"type":"array"}');
    expect(inputText(container)).toBe(record.input);
  });
});

describe("a slow file read", () => {
  it("loses to a later upload that finishes first", async () => {
    const { container } = await renderApp();
    const first = pickFile(container, "input");
    const second = pickFile(container, "input");
    await second("[2]");
    await first("[1]");

    expect(inputText(container)).toBe("[2]");
  });

  it("loses to an edit", async () => {
    const { container } = await renderApp();
    const finish = pickFile(container, "input");
    typeInput(container, "[9]");
    await finish("[1]");

    expect(inputText(container)).toBe("[9]");
  });

  it("loses to Clear", async () => {
    const { container } = await renderApp();
    const finish = pickFile(container, "input");
    await click("Clear input");
    await finish("[1]");

    expect(inputText(container)).toBe("");
  });

  it("loses to a later schema upload that finishes first", async () => {
    const { container } = await renderApp();
    await click("Schema");
    const first = pickFile(container, "schema");
    const second = pickFile(container, "schema");
    await second('{"type":"array"}');
    await first('{"type":"null"}');

    expect(schemaBox().value).toBe('{"type":"array"}');
  });

  it("loses to a schema edit", async () => {
    const { container } = await renderApp();
    await click("Schema");
    const finish = pickFile(container, "schema");
    typeSchema("{}");
    await finish('{"type":"null"}');

    expect(schemaBox().value).toBe("{}");
  });

  it("loses to Clear schema", async () => {
    const { container } = await renderApp();
    await click("Schema");
    typeSchema("{}");
    const finish = pickFile(container, "schema");
    await click("Clear schema");
    await finish('{"type":"null"}');

    expect(schemaBox().value).toBe("");
  });
});

describe("input over 10 MB", () => {
  it.each([
    ["ASCII", "a".repeat(10 * 1024 * 1024)],
    // Fewer than 10 million characters, more than 10 MB in UTF-8
    ["multibyte", "é".repeat(5 * 1024 * 1024)],
  ])("is rejected for %s text and keeps document and result", async (_, extra) => {
    const { container } = await renderApp();
    await click("Minify");
    await waitFor(() => {
      expect(container.querySelectorAll(".cm-editor")).toHaveLength(2);
    });
    const before = inputText(container);
    const view = editorView(container);

    act(() => {
      view.dispatch({ changes: { from: 1, insert: extra } });
    });
    await sleep(400);

    expect(editorView(container) === view).toBe(true);
    expect(inputText(container)).toBe(before);
    expect(resultText(container)).toContain('"John"');
    expect(tray()).toHaveTextContent("larger than 10 MB");
    expect(button("Minify")).toBeEnabled();
  });
});

describe("empty input and schema verdict", () => {
  it("shows a neutral message for empty input, also when typed away", async () => {
    const { container } = await renderApp();
    await click("Clear input");
    expect(tray()).toHaveTextContent("Paste or upload JSON to start.");

    typeInput(container, "[1]");
    typeInput(container, "");
    await sleep(400);
    expect(tray()).toHaveTextContent("Paste or upload JSON to start.");
  });

  it("drops the verdict when the input or the schema changes", async () => {
    const { container } = await renderApp();
    await click("Schema");
    typeSchema('{"type":"object"}');
    await click("Check Schema");
    expect(screen.getByText("JSON is valid against the schema.")).toBeVisible();

    typeInput(container, "[1]");
    expect(screen.getByText("Not checked yet.")).toBeVisible();
    await sleep(400);
    await click("Check Schema");
    expect(screen.getByText(/must be object/)).toBeVisible();

    typeSchema('{"type":"array"}');
    expect(screen.queryByText(/must be object/)).toBeNull();
    expect(screen.getByText("Not checked yet.")).toBeVisible();
  });
});

describe("the saved workspace arriving under a focused input", () => {
  /** The user is in the empty editor before the browser storage has answered. */
  const focusBeforeLoad = async (record: unknown) => {
    const load = deferred<unknown>();
    vi.mocked(get).mockImplementation(() => load.promise);
    const { container } = render(<App />);
    await waitFor(() => editorView(container));
    const view = editorView(container);
    act(() => {
      view.contentDOM.focus();
    });
    await act(async () => {
      load.resolve(record);
      await load.promise;
    });
    await waitFor(() => {
      expect(inputText(container)).not.toBe("");
    });
    // The same editor, still focused: a paste has somewhere to go
    expect(editorView(container) === view).toBe(true);
    expect(view.contentDOM).toHaveFocus();
    return { container, view };
  };

  it("lets a paste replace the example that has just appeared", async () => {
    const { container, view } = await focusBeforeLoad(undefined);

    act(() => {
      view.dispatch(view.state.replaceSelection('{"a":1 "b":2}'));
    });

    expect(inputText(container)).toBe('{"a":1 "b":2}');
    await waitFor(() => {
      expect(button("Repair JSON")).toBeEnabled();
    });
  });

  it("does not select restored work, so typing cannot wipe it", async () => {
    const { view } = await focusBeforeLoad({
      input: "[1]",
      result: null,
      schemaText: "",
      isExample: false,
      isCleared: false,
    });

    expect(view.state.selection.main.empty).toBe(true);
  });
});
