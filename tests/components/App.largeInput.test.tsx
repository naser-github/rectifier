import "@testing-library/jest-dom/vitest";

import { act, waitFor } from "@testing-library/react";
import { language } from "@codemirror/language";
import { get, set } from "idb-keyval";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkerRequest } from "../../src/domain/workerProtocol";
import {
  click,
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

setupAppTest();

beforeEach(() => {
  vi.mocked(get).mockClear();
  vi.mocked(set).mockClear();
});

const sleep = (ms: number): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const tray = (): HTMLElement => {
  const element = document.querySelector<HTMLElement>(
    '[aria-label="Validation status"]',
  );
  if (element === null) throw new Error("status region missing");
  return element;
};

/** About 30 KB with the missing comma on line 1501. */
const brokenText = (eol: string): string => {
  const lines = ["["];
  for (let line = 2; line <= 2999; line += 1) {
    lines.push("1234567,");
  }
  lines[1500] = '{"a":1 "b":2},';
  lines.push("1", "]");
  return lines.join(eol);
};

const requests = () => {
  const spy = vi.spyOn(FakeWorker.prototype, "postMessage");
  return (): WorkerRequest[] => spy.mock.calls.map(([request]) => request);
};

// The first app render in a file can pass 5 s on a loaded machine
describe("a 30 KB file", { timeout: 30_000 }, () => {
  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["CR", "\r"],
  ])("is editable and Go to error reaches line 1501 (%s)", async (_, eol) => {
    const sent = requests();
    const text = brokenText(eol);
    expect(text.length).toBeGreaterThan(25_000);
    const { container } = await renderApp();
    await upload(container, text);
    await waitFor(() => {
      expect(tray()).toHaveTextContent("Line 1501");
    });

    const view = editorView(container);
    expect(view.state.readOnly).toBe(false);
    expect(view.state.doc.lines).toBe(3001);
    expect(container).not.toHaveTextContent("preview only");

    act(() => {
      view.dispatch({ selection: { anchor: 0 } });
    });
    await click(/line 1501, col/i);
    const { head } = view.state.selection.main;
    const line = view.state.doc.lineAt(head);
    expect(line.number).toBe(1501);
    expect(line.text.slice(head - line.from)).toMatch(/^"b":2/u);

    // The protected original keeps its line endings
    const sources = sent().flatMap((request) =>
      request.kind === "set-source" ? [request.source.text] : [],
    );
    expect(sources.at(-1)).toBe(text);

    act(() => {
      view.dispatch({ changes: { from: head, insert: "," } });
    });
    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
  });
});

describe("a CRLF upload formatted without edits", () => {
  it("uses the original text", async () => {
    const sent = requests();
    const text = `{\r\n"a": "${"x".repeat(30_000)}",\r\n"b": 2\r\n}`;
    const { container } = await renderApp();
    await upload(container, text);
    await waitFor(() => {
      expect(tray()).toHaveTextContent("JSON is valid");
    });
    await click("Minify");
    await waitFor(() => {
      expect(container.querySelectorAll(".cm-editor")).toHaveLength(2);
    });
    await sleep(1_700);

    const sources = sent().flatMap((request) =>
      request.kind === "set-source" ? [request.source.text] : [],
    );
    // One new document: the editor never sent its LF copy back
    expect(sources.filter((source) => source.includes('"b": 2'))).toEqual([text]);
    expect(vi.mocked(set).mock.calls.at(-1)?.[1]).toMatchObject({ input: text });
  });
});

/** Longest string handed to TextEncoder while `run` runs. */
const longestEncoded = async (run: () => Promise<void>): Promise<number> => {
  const encode = vi.spyOn(TextEncoder.prototype, "encode");
  await run();
  const longest = Math.max(0, ...encode.mock.calls.map(([text]) => text?.length ?? 0));
  encode.mockRestore();
  return longest;
};

describe("typing in a large document", () => {
  // Over a third of the limit in characters, where the size is not obvious
  const large = `["${"a".repeat(4 * 1024 * 1024)}"]`;

  it("does not encode the whole document to check or save it", async () => {
    const { container } = await renderApp();
    await upload(container, large);
    const view = editorView(container);
    await waitFor(() => {
      expect(view.state.doc.length).toBe(large.length);
    });

    const longest = await longestEncoded(async () => {
      for (const from of [2, large.length - 3]) {
        act(() => {
          view.dispatch({ changes: { from, insert: "é" } });
        });
      }
      await sleep(1_700);
    });

    expect(view.state.doc.length).toBe(large.length + 2);
    expect(longest).toBeLessThan(1024 * 1024);
  }, 60_000);

  it("still rejects an edit past 10 MB after smaller edits", async () => {
    const { container } = await renderApp();
    await upload(container, large);
    const view = editorView(container);
    await waitFor(() => {
      expect(view.state.doc.length).toBe(large.length);
    });
    const insert = (text: string): void => {
      act(() => {
        view.dispatch({ changes: { from: 2, insert: text } });
      });
    };
    // Exactly 10 MB: the large document plus é (2 bytes) and astral (4 bytes)
    const room = 10 * 1024 * 1024 - large.length;
    insert("\u{1F600}".repeat(100));
    insert("é".repeat((room - 400) / 2));
    const atLimit = view.state.doc.length;
    expect(tray()).not.toHaveTextContent("larger than 10 MB");

    insert("a");

    expect(view.state.doc.length).toBe(atLimit);
    expect(tray()).toHaveTextContent("larger than 10 MB");
  }, 60_000);
});

describe("highlighting", () => {
  it("is off above the measured size and on again below it", async () => {
    const { container } = await renderApp();
    const view = editorView(container);
    expect(view.state.facet(language)).not.toBeNull();

    act(() => {
      view.dispatch({ changes: { from: 1, insert: " ".repeat(1024 * 1024) } });
    });
    expect(view.state.facet(language)).toBeNull();

    act(() => {
      view.dispatch({ changes: { from: 1, to: 1 + 1024 * 1024 } });
    });
    expect(view.state.facet(language)).not.toBeNull();

    await upload(container, `[${" ".repeat(1024 * 1024)}]`);
    await waitFor(() => {
      expect(editorView(container).state.doc.length).toBeGreaterThan(1024 * 1024);
    });
    expect(editorView(container).state.facet(language)).toBeNull();
  });
});
