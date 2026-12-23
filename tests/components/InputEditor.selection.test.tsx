import "@testing-library/jest-dom/vitest";

import { act, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  InputEditor,
  type InputEditorHandle,
} from "../../src/components/editor/InputEditor";
import type { Diagnostic } from "../../src/domain/diagnostics";
import { editorView } from "../helpers/appHarness";

const TEXT = '{"a":1 "b":2}';
const diagnostic: Diagnostic = {
  code: "json.missing-comma",
  message: "Missing comma between values.",
  position: { offset: 7, line: 1, column: 8 },
  reliability: "confirmed",
  repairState: "eligible",
  severity: "error",
};

const setup = () => {
  const ref = createRef<InputEditorHandle>();
  const ui = (diagnostics: Diagnostic[]) => (
    <InputEditor ref={ref} value={TEXT} onChange={vi.fn()} diagnostics={diagnostics} />
  );
  const view = render(ui([]));
  return {
    ref,
    container: view.container,
    editor: editorView(view.container),
    validate: () => {
      view.rerender(ui([diagnostic]));
    },
  };
};

const selection = (editor: ReturnType<typeof editorView>) => [
  editor.state.selection.main.from,
  editor.state.selection.main.to,
];

describe("InputEditor — validation and the caret", () => {
  it("marks the error but keeps the selection while the editor has focus", () => {
    const { container, editor, validate } = setup();
    act(() => {
      editor.contentDOM.focus();
      editor.dispatch({ selection: { anchor: 1, head: 4 } });
    });
    validate();

    expect(selection(editor)).toEqual([1, 4]);
    expect(container.querySelector(".cm-error-mark")).not.toBeNull();
    expect(container.querySelector(".cm-error-focus")).toBeNull();
    expect(container.querySelector(".cm-error-focused")).not.toBeNull();
  });

  it("places a collapsed caret and highlight on the first error without focus", () => {
    const { container, editor, validate } = setup();
    validate();

    expect(selection(editor)).toEqual([7, 7]);
    expect(container.querySelector(".cm-error-focus")?.textContent).toContain('"b"');
  });

  it("Go to error uses a caret plus highlight, not a text selection", () => {
    const { ref, container, editor } = setup();
    act(() => {
      ref.current?.focusLocation(diagnostic.position);
    });

    expect(selection(editor)).toEqual([7, 7]);
    expect(container.querySelector(".cm-error-focus")).not.toBeNull();
    expect(document.activeElement).toBe(editor.contentDOM);
  });

  it("undoes typing with the keyboard", () => {
    const { editor } = setup();
    act(() => {
      editor.dispatch({ changes: { from: 0, insert: "[" }, userEvent: "input.type" });
    });
    act(() => {
      fireEvent.keyDown(editor.contentDOM, { key: "z", code: "KeyZ", ctrlKey: true });
    });

    expect(editor.state.doc.toString()).toBe(TEXT);
  });
});
