import { act, cleanup, render } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ResultEditor } from "../../src/components/editor/ResultEditor";

afterEach(cleanup);

const viewIn = (container: HTMLElement): EditorView => {
  const element = container.querySelector<HTMLElement>(".cm-editor");
  const view = element ? EditorView.findFromDOM(element) : null;
  if (!view) throw new Error("editor missing");
  return view;
};

describe("ResultEditor", () => {
  it("does not report a replacement from outside as an edit", () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <ResultEditor value="[1]" language="json" onChange={onChange} />,
    );

    rerender(<ResultEditor value="[2]" language="json" onChange={onChange} />);

    expect(viewIn(container).state.doc.toString()).toBe("[2]");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps carriage returns through edits", () => {
    const onChange = vi.fn();
    const { container } = render(
      <ResultEditor value={'a\n"b\rc\r\nd"'} language="text" onChange={onChange} />,
    );
    const view = viewIn(container);

    act(() => {
      view.dispatch({ changes: { from: 0, to: 1, insert: "z" } });
    });

    expect(onChange).toHaveBeenLastCalledWith('z\n"b\rc\r\nd"');
  });
});
