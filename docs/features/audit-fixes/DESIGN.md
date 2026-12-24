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

## Rules for steps 17 to 19

Existing tokens only. No dark mode. Look and spacing follow `doc/ui/rectifier-light-v1.html`, but text is
never smaller than 11px. Every control is at least 32px high (40px on phones), has a visible focus ring and
an accessible name. Reduced motion removes transitions.

## Step 17: result panel

- Header: title and status on the left; then the Code, Tree, Object switch; then Copy and Download. All five
  are always rendered. The header wraps to a second line instead of overflowing.
- Disabled controls: 40% opacity, focusable, explained with `DisabledReason` on hover and keyboard focus.
  No result: "Create a result first." Tree or Object for YAML, XML, CSV: "Only JSON results have Tree and
  Object views." A disabled control exposes one button to assistive technology, not two.
- Copy success: shared `Toast` "Result copied". Download: toast "Download started". Copy failure: no
  success toast; show a `role="alert"` line in the panel's error slot: "Could not copy. Select the text and
  copy it yourself." It stays until the next action.
- Tree and Object: an empty key is shown as `""`. A collapsed object is `{…}`, a collapsed array `[…]`.
- Convert menu: Escape closes it and focus returns to Convert. It closes when input becomes invalid.

## Step 18: Schema drawer and status tray

### Drawer

- From 1024px: a panel on the right edge, from under the header to the bottom, `w-[min(390px,100%)]`,
  `bg-paper`, `border-l border-black`, shadow to the left, above the workspace (overlay, nothing is pushed or
  resized). It never covers an action button at 1024 or 1440. It is not modal.
- Below 1024px: the same panel is a modal sheet over the whole width, under the header. Focus stays inside,
  the page behind is inert.
- Head: "JSON Schema" and a close button. Body scrolls: one line of help ("Paste optional rules. Schema
  checking needs valid JSON."), editor (`font-code`, at least 240px high), upload and clear, "Check schema"
  (primary: black), then the result block from step 16.
- Opening focuses the schema editor. Escape and the close button close it and return focus to the button that
  opened it.
- Opener from 1024px: the vertical black SCHEMA tab on the right edge. The workspace keeps enough right
  padding that the tab covers no control. Below 1024px: no vertical tab; a "Schema" button sits at the end
  of the Input/Result tab row.

### Status and error tray

- A card below the workspace with the workspace's side margins: `border border-line rounded-md bg-white/75`,
  red border when there are errors.
- Left: a 32px square badge with the error count (red), or a check mark (black) when valid, or "…" while
  checking. Middle: a bold summary ("3 errors", "JSON is valid", "Checking JSON") and one line of detail.
  Right: "Go to error" when errors exist. It moves the caret to the first error.
- The error list and its paging stay below the summary, with the height limit and row content from step 13.
- Upload and size errors show as a red line inside the same card. They never push a button off the screen.
- Empty input: summary "No JSON yet", detail "Paste or upload JSON to start."

## Step 19: frame, font and phone layout

- From 1024px: the dark page (`#292929`) with a centred frame: `max-w-[1500px]`, 18px outer margin, black
  border 14px thick with 14px radius, paper inside with 7px radius. Height `calc(100dvh - 36px)`; no page
  scroll at 1440x900 and 1024x768. Below 1024px: no frame, paper fills the screen.
- Font: self-hosted Prompt from `@fontsource/prompt`, only the weights in use. No request to another host.
- Phone (390 and 320px): one column. Order: header, tab row (Input, Result, Schema), content, tray. Input
  tab: editor panel (at least 240px high), then the actions in a two-column grid (Beautify, Minify, Convert,
  and Repair JSON across the full width). The page may scroll vertically; never sideways. The Convert menu
  stays inside the screen. Nothing floats over a control.
- On phones a successful action and an accepted repair open the Result tab and focus a visible control. A
  failed action shows its error where the user now is.
- Fix opacity modifiers: `bg-black/5`, `bg-red-accent/15` and similar must produce CSS. Keep the hex tokens;
  add channel variables if Tailwind needs them.
