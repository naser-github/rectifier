/**
 * Controlled CodeMirror 6 editor for JSON input.
 *
 * Features:
 * - JSON syntax highlighting via @codemirror/lang-json
 * - Line numbers and code folding for objects / arrays
 * - Controlled value + onChange (never mutates caller's value)
 * - Holds the full document up to 10 MB; no highlighting for large documents
 * - Error decorations from `diagnostics` prop (confirmed only)
 * - Without editor focus, caret + highlight + scroll to the first confirmed
 *   error. A focused editor keeps its caret and selection (PRD §7.3)
 * - Imperative `focusLocation` handle so ErrorTray can move caret to any error
 * - Undo history; the parent remounts the editor (React `key`) when the
 *   document is replaced from outside, so undo never crosses documents
 *
 * Design token: the CodeMirror theme references `var(--color-red)` defined in
 * src/styles/global.css :root — no edit to global.css is needed and no raw hex
 * is duplicated here.
 *
 * Non-color error cue (PRD §16): `.cm-error-mark` applies a wavy red underline
 * in addition to the red color, so errors are distinguishable without relying
 * on color alone.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

import {
  defaultKeymap,
  history,
  historyKeymap,
  isolateHistory,
} from "@codemirror/commands";
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import {
  codeFolding,
  defaultHighlightStyle,
  foldGutter,
  syntaxHighlighting,
} from "@codemirror/language";
import { json } from "@codemirror/lang-json";

import type { SourcePosition } from "../../domain/diagnostics";
import type { Diagnostic } from "../../domain/diagnostics";
import {
  buildErrorDecorations,
  diagnosticRange,
  firstConfirmedError,
  type ErrorRange,
} from "./errorDecorations";
import {
  exceedsSizeLimit,
  getByteSizeBound,
  MAX_INPUT_BYTES,
  noteWithinSizeLimit,
} from "../../lib/size";

// CSS variable holding the red accent — defined in src/styles/global.css :root.
// Using the variable keeps the token in one place and avoids a global.css edit.
const RED_ACCENT_VAR = "var(--color-red)";

// Translucent red for the focused-error highlight. Derived from the
// single red design token via color-mix (28% over transparent) so no raw hex is
// duplicated and global.css stays untouched — matches the approved prototype's
// selection background (rgba(234,66,66,.28)).
const ERROR_SELECTION_BACKGROUND = `color-mix(in srgb, ${RED_ACCENT_VAR} 28%, transparent)`;

// CSS class applied to the .cm-editor element when the editor has errors.
const ERROR_FOCUSED_CLASS = "cm-error-focused";
const ERROR_FOCUS_CLASS = "cm-error-focus";
// Longer documents are not parsed, coloured or folded. Measured in
// doc/performance.md.
const MAX_HIGHLIGHTED_LENGTH = 1024 * 1024;

// ---------------------------------------------------------------------------
// CodeMirror theme extension
// ---------------------------------------------------------------------------
const errorFocusTheme = EditorView.theme({
  // Red caret when the editor has confirmed errors.
  [`&.${ERROR_FOCUSED_CLASS} .cm-content`]: {
    caretColor: RED_ACCENT_VAR,
  },
  // Highlight of the focused error; the inset bar shows the caret position even
  // while the editor does not have focus (PRD §7.3).
  [`& .${ERROR_FOCUS_CLASS}`]: {
    backgroundColor: ERROR_SELECTION_BACKGROUND,
    boxShadow: `inset 2px 0 0 ${RED_ACCENT_VAR}`,
  },
  // Error mark: red text color + underline (non-color cue, PRD §16).
  "& .cm-error-mark": {
    color: RED_ACCENT_VAR,
    textDecoration: `underline wavy ${RED_ACCENT_VAR}`,
  },
});

// ---------------------------------------------------------------------------
// StateEffect + StateField for controlled error decorations.
// ---------------------------------------------------------------------------
const setErrorDecorationsEffect = StateEffect.define<DecorationSet>();

const errorDecorationsField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(value, tr) {
    let updated = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setErrorDecorationsEffect)) {
        updated = effect.value;
      }
    }
    return updated;
  },
  provide(field) {
    return [
      EditorView.decorations.from(field),
      // Through the facet, so CodeMirror keeps the class when it redraws.
      EditorView.editorAttributes.from(field, (decorations) => ({
        class: decorations.size > 0 ? ERROR_FOCUSED_CLASS : "",
      })),
    ];
  },
});

const setErrorFocusEffect = StateEffect.define<ErrorRange | null>();

/** The highlighted error; it goes away when the user types or moves. */
const errorFocusField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setErrorFocusEffect)) {
        const range = effect.value;
        if (range === null || range.from === range.to) return Decoration.none;
        const mark = Decoration.mark({ class: ERROR_FOCUS_CLASS });
        return Decoration.set([mark.range(range.from, range.to)]);
      }
    }
    return tr.docChanged || tr.selection ? Decoration.none : value;
  },
  provide(field) {
    return EditorView.decorations.from(field);
  },
});

// ---------------------------------------------------------------------------
// Size limit: the UTF-8 size is counted edit by edit, never from a full copy.
// ---------------------------------------------------------------------------
const rangeByteSize = (doc: Text, from: number, to: number): number => {
  let bytes = 0;
  for (const chunk of doc.iterRange(from, to)) bytes += getByteSizeBound(chunk);
  return bytes;
};

const byteSizeAfter = (bytes: number, tr: Transaction): number => {
  let next = bytes;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    next +=
      rangeByteSize(inserted, 0, inserted.length) -
      rangeByteSize(tr.startState.doc, fromA, toA);
  });
  return next;
};

/** Upper bound of the document's UTF-8 size, see `getByteSizeBound`. */
const byteSizeField = StateField.define<number>({
  create(state) {
    return rangeByteSize(state.doc, 0, state.doc.length);
  },
  update(bytes, tr) {
    return tr.docChanged ? byteSizeAfter(bytes, tr) : bytes;
  },
});

/** Refuses an edit before the document changes, so nothing is lost. */
const sizeLimit = (onOversize: () => void): Extension => [
  byteSizeField,
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.newDoc.length * 3 <= MAX_INPUT_BYTES) return tr;
    const bound = byteSizeAfter(tr.startState.field(byteSizeField), tr);
    // Near the limit with surrogate pairs the bound is too high: count exactly
    if (bound <= MAX_INPUT_BYTES || !exceedsSizeLimit(tr.newDoc.toString())) return tr;
    onOversize();
    return [];
  }),
];

// ---------------------------------------------------------------------------
// Highlighting, switched off for large documents.
// ---------------------------------------------------------------------------
const highlightingFor = (length: number): Extension =>
  length > MAX_HIGHLIGHTED_LENGTH
    ? []
    : [json(), syntaxHighlighting(defaultHighlightStyle)];

const sizedHighlighting = (length: number): Extension => {
  const compartment = new Compartment();
  return [
    compartment.of(highlightingFor(length)),
    EditorState.transactionExtender.of((tr) => {
      const isLarge = tr.newDoc.length > MAX_HIGHLIGHTED_LENGTH;
      if (isLarge === tr.startState.doc.length > MAX_HIGHLIGHTED_LENGTH) return null;
      return {
        effects: compartment.reconfigure(highlightingFor(tr.newDoc.length)),
      };
    }),
  ];
};

/** Puts a collapsed caret and the highlight on the error and scrolls to it. */
const showError = (view: EditorView, position: SourcePosition): void => {
  const range = diagnosticRange(view.state.doc, position);
  view.dispatch({
    selection: { anchor: range.from },
    effects: setErrorFocusEffect.of(range),
    scrollIntoView: true,
  });
};

// ---------------------------------------------------------------------------
// ViewPlugin that forwards document changes to the onChange callback.
// ---------------------------------------------------------------------------
const makeOnChangePlugin = (onChange: (text: string) => void): Extension =>
  ViewPlugin.fromClass(
    class {
      update(update: ViewUpdate): void {
        if (!update.docChanged) return;
        const text = update.state.doc.toString();
        if (update.state.field(byteSizeField) <= MAX_INPUT_BYTES) {
          noteWithinSizeLimit(text);
        }
        onChange(text);
      }
    },
  );

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface InputEditorProps {
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly diagnostics: readonly Diagnostic[];
  /** The value is the sample, not the user's own document. */
  readonly isExample?: boolean;
  /** An edit was refused because the document would pass 10 MB. */
  readonly onOversize?: (() => void) | undefined;
}

export interface InputEditorHandle {
  /** Move the editor caret and focus to the given source position. */
  focusLocation(position: SourcePosition): void;
  /** Same, without a highlight: the caret goes exactly there, also at the end. */
  focusCaret(position: SourcePosition): void;
  /** Replaces the whole document as one user edit, so Undo brings it back. */
  replaceText(text: string): void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const InputEditor = forwardRef<InputEditorHandle, InputEditorProps>(
  function InputEditor(
    { value, onChange, diagnostics, isExample = false, onOversize },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const suppressChangeRef = useRef(false);
    // The text the editor document stands for. The document itself differs for
    // CRLF and CR files, and reading it back would copy all of it.
    const textRef = useRef(value);

    // Track whether the editor currently has confirmed errors.
    const [hasConfirmedError, setHasConfirmedError] = useState(false);

    // Keep onChange in a ref so the ViewPlugin closure is always current.
    const onChangeRef = useRef(onChange);
    const onOversizeRef = useRef(onOversize);
    useEffect(() => {
      onChangeRef.current = onChange;
      onOversizeRef.current = onOversize;
    }, [onChange, onOversize]);

    // -----------------------------------------------------------------------
    // Mount the EditorView once and destroy it on unmount.
    // -----------------------------------------------------------------------
    useEffect(() => {
      const container = containerRef.current;
      if (container === null) return;

      const view = new EditorView({
        state: EditorState.create({
          extensions: [
            lineNumbers(),
            foldGutter(),
            codeFolding(),
            sizedHighlighting(value.length),
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            errorDecorationsField,
            errorFocusField,
            errorFocusTheme,
            sizeLimit(() => onOversizeRef.current?.()),
            makeOnChangePlugin((text) => {
              if (suppressChangeRef.current) {
                return;
              }
              textRef.current = text;
              onChangeRef.current(text);
            }),
            EditorView.lineWrapping,
          ],
        }),
        parent: container,
      });
      // Inserted after creation on purpose: a view created with a long wrapped
      // line draws its line gap unwrapped, then lays out the whole line, which
      // blocks the page for seconds at 10 MB.
      suppressChangeRef.current = true;
      view.dispatch({
        changes: { from: 0, insert: value },
        annotations: Transaction.addToHistory.of(false),
      });
      suppressChangeRef.current = false;

      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: mount once
    }, []);

    // -----------------------------------------------------------------------
    // Sync controlled value into the editor when it changes externally.
    // -----------------------------------------------------------------------
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;

      if (value === textRef.current) return;
      textRef.current = value;

      suppressChangeRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: value },
          annotations: Transaction.addToHistory.of(false),
        });
      } finally {
        suppressChangeRef.current = false;
      }
      // The sample can arrive under a user who is about to paste: their text
      // replaces it instead of landing in front of it.
      if (
        isExample &&
        view.contentDOM.ownerDocument.activeElement === view.contentDOM
      ) {
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
      }
    }, [value, isExample]);

    // -----------------------------------------------------------------------
    // Sync diagnostics → decorations + error-focused state.
    // -----------------------------------------------------------------------
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;

      const decos = buildErrorDecorations(diagnostics, view.state);
      view.dispatch({ effects: setErrorDecorationsEffect.of(decos) });

      const first = firstConfirmedError(diagnostics);
      setHasConfirmedError(first !== undefined);

      if (first === undefined) {
        view.dispatch({ effects: setErrorFocusEffect.of(null) });
      } else if (view.contentDOM.ownerDocument.activeElement !== view.contentDOM) {
        // Never move the caret of a user who is typing (PRD §7.3).
        showError(view, first.position);
      }
    }, [diagnostics]);

    // -----------------------------------------------------------------------
    // Imperative handle — focusLocation.
    // -----------------------------------------------------------------------
    useImperativeHandle(
      ref,
      () => ({
        focusLocation(position: SourcePosition): void {
          const view = viewRef.current;
          if (view === null) return;

          showError(view, position);
          view.focus();
        },
        focusCaret(position: SourcePosition): void {
          const view = viewRef.current;
          if (view === null) return;

          const { doc } = view.state;
          const line = doc.line(Math.min(Math.max(position.line, 1), doc.lines));
          view.dispatch({
            selection: { anchor: Math.min(line.from + position.column - 1, line.to) },
            scrollIntoView: true,
          });
          view.focus();
        },
        replaceText(text: string): void {
          const view = viewRef.current;
          if (view === null) return;

          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: text },
            selection: { anchor: 0 },
            annotations: isolateHistory.of("full"),
            userEvent: "input.replace",
            scrollIntoView: true,
          });
        },
      }),
      [],
    );

    // -----------------------------------------------------------------------
    // Render.
    // -----------------------------------------------------------------------
    return (
      <div
        role="region"
        aria-label="Input JSON editor"
        data-has-error={hasConfirmedError ? "" : undefined}
        className="h-full w-full overflow-hidden"
      >
        <div ref={containerRef} className="h-full w-full font-mono text-sm" />
      </div>
    );
  },
);
