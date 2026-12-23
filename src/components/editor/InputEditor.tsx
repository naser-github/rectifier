/**
 * Controlled CodeMirror 6 editor for JSON input.
 *
 * Features:
 * - JSON syntax highlighting via @codemirror/lang-json
 * - Line numbers and code folding for objects / arrays
 * - Controlled value + onChange (never mutates caller's value)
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

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Compartment, StateEffect, StateField, Transaction } from "@codemirror/state";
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
import { EditorState, type Extension } from "@codemirror/state";

import type { SourcePosition } from "../../domain/diagnostics";
import type { Diagnostic } from "../../domain/diagnostics";
import {
  buildErrorDecorations,
  errorTokenRange,
  firstConfirmedError,
  type ErrorRange,
} from "./errorDecorations";
import { exceedsSizeLimit, MAX_INPUT_BYTES } from "../../lib/size";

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
const LARGE_INPUT_PREVIEW_LIMIT = 20_000;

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

/** Puts a collapsed caret and the highlight on the error and scrolls to it. */
const showError = (view: EditorView, offset: number): void => {
  const range = errorTokenRange(
    view.state.doc.toString(),
    Math.min(offset, view.state.doc.length),
  );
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
        if (update.docChanged) {
          onChange(update.state.doc.toString());
        }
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
  /** An edit was refused because the document would pass 10 MB. */
  readonly onOversize?: (() => void) | undefined;
}

export interface InputEditorHandle {
  /** Move the editor caret and focus to the given source position. */
  focusLocation(position: SourcePosition): void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const InputEditor = forwardRef<InputEditorHandle, InputEditorProps>(
  function InputEditor({ value, onChange, diagnostics, onOversize }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const suppressChangeRef = useRef(false);
    const readOnlyCompartmentRef = useRef(new Compartment());
    const isLargeInput = value.length > LARGE_INPUT_PREVIEW_LIMIT;
    const displayValue = getDisplayValue(value);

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
          doc: displayValue,
          extensions: [
            lineNumbers(),
            foldGutter(),
            codeFolding(),
            json(),
            syntaxHighlighting(defaultHighlightStyle),
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            errorDecorationsField,
            errorFocusField,
            errorFocusTheme,
            readOnlyCompartmentRef.current.of([
              EditorState.readOnly.of(isLargeInput),
              EditorView.editable.of(!isLargeInput),
            ]),
            // Refused before the document changes, so nothing is lost
            EditorState.transactionFilter.of((tr) => {
              // One UTF-16 unit is at most 3 UTF-8 bytes: skip the string copy
              // for documents that cannot pass the limit.
              if (!tr.docChanged || tr.newDoc.length * 3 <= MAX_INPUT_BYTES) return tr;
              if (!exceedsSizeLimit(tr.newDoc.toString())) return tr;
              onOversizeRef.current?.();
              return [];
            }),
            makeOnChangePlugin((text) => {
              if (suppressChangeRef.current) {
                return;
              }
              onChangeRef.current(text);
            }),
            EditorView.lineWrapping,
          ],
        }),
        parent: container,
      });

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

      const current = view.state.doc.toString();
      if (current === displayValue) return;

      suppressChangeRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: displayValue },
          annotations: Transaction.addToHistory.of(false),
        });
      } finally {
        suppressChangeRef.current = false;
      }
    }, [displayValue]);

    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;

      view.dispatch({
        effects: readOnlyCompartmentRef.current.reconfigure([
          EditorState.readOnly.of(isLargeInput),
          EditorView.editable.of(!isLargeInput),
        ]),
      });
    }, [isLargeInput]);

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
        showError(view, first.position.offset);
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

          showError(view, position.offset);
          view.focus();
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
        {isLargeInput && (
          <div className="border-b border-line bg-paper px-3 py-2 text-xs text-muted">
            Large input preview only. Actions use the full input.
          </div>
        )}
        <div ref={containerRef} className="h-full w-full font-mono text-sm" />
      </div>
    );
  },
);

function getDisplayValue(value: string): string {
  if (value.length <= LARGE_INPUT_PREVIEW_LIMIT) {
    return value;
  }

  return `${value.slice(0, LARGE_INPUT_PREVIEW_LIMIT)}\n\nLarge input preview only. Actions use the full input.`;
}
