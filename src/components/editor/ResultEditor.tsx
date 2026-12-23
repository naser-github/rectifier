import { useEffect, useRef, forwardRef, useImperativeHandle } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { Annotation, EditorState, Transaction } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import {
  codeFolding,
  foldGutter,
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";

export interface ResultEditorProps {
  readonly value: string;
  readonly language: "json" | "text";
  readonly readOnly?: boolean;
  readonly onChange?: ((text: string) => void) | undefined;
}

export interface ResultEditorHandle {
  focus(): void;
}

/** Marks a document that the app put there, which is not a user edit. */
const fromOutside = Annotation.define<boolean>();

export const ResultEditor = forwardRef<ResultEditorHandle, ResultEditorProps>(
  function ResultEditor({ value, language, readOnly = false, onChange }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    useEffect(() => {
      onChangeRef.current = onChange;
    }, [onChange]);

    useImperativeHandle(ref, () => ({
      focus() {
        viewRef.current?.focus();
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (container === null) return;

      const extensions = [
        // Keeps a carriage return inside a CSV cell as part of its line.
        EditorState.lineSeparator.of("\n"),
        lineNumbers(),
        foldGutter(),
        codeFolding(),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
        EditorView.editable.of(!readOnly),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
      ];

      if (language === "json") {
        extensions.push(json());
      }

      if (onChange && !readOnly) {
        extensions.push(
          EditorView.updateListener.of((update) => {
            const isOutside = update.transactions.some((tr) =>
              tr.annotation(fromOutside),
            );
            if (update.docChanged && !isOutside) {
              onChangeRef.current?.(update.state.doc.toString());
            }
          }),
        );
      }

      const view = new EditorView({
        state: EditorState.create({ extensions }),
        parent: container,
      });
      // Inserted after creation on purpose, as in InputEditor: a view created
      // with a long wrapped line lays out the whole line.
      view.dispatch({
        changes: { from: 0, insert: value },
        annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)],
      });

      viewRef.current = view;
      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync external value changes into the editor
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      const current = view.state.doc.toString();
      if (current === value) return;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        annotations: fromOutside.of(true),
      });
    }, [value]);

    return <div ref={containerRef} className="h-full w-full font-code text-sm" />;
  },
);
