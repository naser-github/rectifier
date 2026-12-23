# Audit fixes: design notes

## Step 14: repair dialogs (issues 24, 26)

Follows `doc/prd.md` "Repair Dialog" and the modal in `doc/ui/rectifier-light-v1.html`. Use only the
existing tokens (`paper`, `white`, `line`, `muted`, `red-accent`, `black`) and fonts. No new packages.

### Frame (`ui/Dialog.tsx`)

- Backdrop `bg-black/60`, centred, `p-4`. Panel `bg-paper`, `border-2 border-black`, `rounded-md`.
- Width: a `size` prop. `wide` is `max-w-3xl` (both repair dialogs). The default stays `max-w-lg`.
- Height `max-h-[90vh]`, flex column. Only the body scrolls. Title bar and action row stay visible.
- Title bar: `h2` 18px semibold, plus one line of `text-xs text-muted` description, and a close
  `IconButton` with the name "Close". Close does the same as Escape.
- Action row: right aligned, `gap-2`, wraps on narrow screens. Every button is at least 40px high.
- Focus: on open, focus the panel heading (`tabIndex={-1}`), so no action is pre-selected. Tab and
  Shift+Tab cycle inside the dialog. The page behind is inert. The dialog is labelled by the heading and
  described by the description line. Enter on the heading does nothing.

### Comparison (new `errors/RepairDiff.tsx`, used by both dialogs)

- Two panes, `grid-cols-2 gap-2.5` from 768px, stacked below (original first).
- Pane: `bg-white border border-line rounded-sm`. Header "Original input" / "Proposed result",
  `text-xs font-semibold`, bottom border. Body `font-code text-xs leading-relaxed whitespace-pre-wrap
  break-all p-2.5 max-h-64 overflow-auto`.
- Marks come from the candidate's edits, so offsets after the first change stay correct.
  - Removed text, original pane: `<del>` with `text-red-accent bg-red-accent/15 line-through`.
  - Added text, result pane: `<ins>` with `text-red-accent bg-red-accent/15 underline decoration-2`.
  - Replaced text: `<del>` in the original and `<ins>` in the result.
  - An insert shows in the original as a thin red caret marker at that place; a removal shows the same
    marker in the result. Both have a screen reader label ("insert here", "removed here").
  - A changed space or line break is shown with a visible symbol (`␠`, `↵`, `⇥`) inside the mark.
- Long text: show each change with 3 lines (or 200 characters) before and after. Merge parts that
  overlap. Between parts show a muted row "… N lines unchanged …". Never render more than 20,000
  characters per pane; if changes remain, show "N more changes are not shown. Accept applies all of them."
- Under the panes: "N syntax changes" as a short list, at most 20 rows, in words and by position:
  "Added `,` at line 3, column 8". No raw offsets.

### Cut-file warning (from step 12)

Above the panes, `role="note"`: `border-2 border-red-accent bg-white p-2.5 text-sm`, bold "Check the end
of your file." followed by the warning text from step 12. Text and border carry the meaning, not colour
alone. It does not disable Accept.

### Preview dialog

Title "Review safe repair". Description is the candidate summary. Buttons: "Reject" (secondary),
"Accept repair" (primary).

### Choice dialog

Title "Choose a repair". Description: the current explanation text. A radio group (native
`input type="radio"`, `accent-color` red) with one card per choice: radio and summary as the label. The
comparison of the selected choice shows below the list; before a selection, each card shows a short
result excerpt around its changes. Nothing is pre-selected. "Apply selected fix" stays disabled with a
`DisabledReason` "Select one choice first". "Edit manually" stays.

### Focus after closing

| Outcome | Focus goes to |
| --- | --- |
| Reject, Escape, Close, backdrop click | the control that opened the dialog (Repair JSON) |
| Edit manually | the input editor, at the location of the first change |
| Accept or Apply | the result view (the Result tab on phones) |

### Motion and states

No animation beyond the existing transitions. Reduced motion needs no extra rule. No dark mode.
