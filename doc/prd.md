# Rectifier Product Requirements Document

## 1. Product Overview

Rectifier is a free, browser-based JSON tool.

It uses a familiar JSON formatter workflow while keeping Rectifier's own
branding, paper-style design, and interaction model.

It helps users:

- Find JSON syntax errors.
- Understand where and why JSON is broken.
- Safely repair clear syntax mistakes.
- Review a likely repair, with every assumption named.
- Choose between repair options when the intended syntax is ambiguous.
- Beautify or minify valid JSON.
- Convert valid JSON to YAML, XML, or CSV.
- Inspect JSON using code, tree, or object views.
- Copy or download the result.

Rectifier works fully inside the user's browser. It does not require an account,
a backend, or AI.

All v1 features are free and available without signing in.

## 2. Product Goals

- Make JSON errors easy to find and understand.
- Keep the original JSON unchanged.
- Never silently guess or change user data.
- Give users control when multiple syntax repairs are possible.
- Keep the interface responsive for JSON files up to 10 MB.
- Provide formatting, conversion, schema checking, and inspection in one tool.
- Keep user JSON private inside the browser.

## 3. Target Users

Rectifier is designed for:

- Developers
- Testers
- Data analysts
- Students
- Support teams
- Non-technical users who need help fixing JSON

## 4. Product Principles

### 4.1 Original Input Is Protected

- The left editor always contains the user's original JSON.
- Product actions must not silently replace the original input. The input changes
  only when the user edits it, or clicks **Use as input** after a repair. Undo in
  the input editor brings the original text back.
- Repaired, formatted, or converted output appears in the result panel.

### 4.2 Automatic Validation

- Rectifier validates input automatically after paste, upload, or editing.
- There is no separate **Validate JSON** button.
- Validation must not block typing.

### 4.3 Safe and Likely Repair

- User data is the meaning of each key and value: the decoded text of a string,
  the exact digits of a number, `true`, `false`, `null`, the type of each value,
  and their order. The way data is written is not data, so `'a'` and `"a"` hold
  the same data.
- A **safe repair** needs no assumption. Rectifier calls a repair safe only when
  one safe meaning exists and no likely rule gives another meaning.
- A **likely repair** rests on named assumptions, such as "the text ends at the
  end of the line". One assumption makes the whole repair likely. Rectifier must
  never call it safe.
- Rectifier may automatically propose a repair only when it is the only one,
  safe or likely.
- Rectifier must show the proposed changes, and every assumption, before applying
  them.
- The user must accept or reject the repair.
- Rectifier must not add, remove, replace, or reorder user data, and must not
  guess it silently. In a likely repair, only a named assumption may decide how
  unclear input is read.

### 4.4 User-Guided Ambiguous Repair

- Rectifier must never automatically choose between multiple valid meanings.
- When Rectifier can generate multiple deterministic solutions, it may show those
  solutions as choices.
- Each choice must preserve the user's data, apart from the assumptions that it
  names, and clearly show how the resulting JSON differs.
- The user must select a choice and review its preview before applying it.
- Rectifier must always provide an **Edit manually** option.
- When reliable choices cannot be generated, Rectifier must only highlight the
  problem and ask the user to edit it manually.
- Rectifier will not accept free-text repair instructions.

### 4.5 Privacy

- JSON, schemas, repairs, and results stay inside the user's browser.
- Rectifier must not send user data to a server.
- The public website counts page views without cookies or custom events. JSON,
  file names, and error text are never sent to analytics.

## 5. Main User Experience

### 5.1 Desktop Layout

The desktop workspace has three main sections:

1. **Input panel:** Original JSON and input actions.
2. **Action dock:** Formatting, conversion, and repair actions.
3. **Result panel:** Generated result, result views, and result actions.

A status tray stays below the main workspace. It shows checking and valid
states, then becomes an error tray when errors are present.

The optional Schema Check feature opens from a separate control near the upper
portion of the workspace. It is not mixed with the main action dock.

### 5.2 Mobile Layout

- Input and result remain easy to access on small screens.
- Users can switch between input and result without losing their work.
- Main actions remain reachable without horizontal page scrolling.
- Error details and repair choices remain readable and usable.

### 5.3 Visual Direction

The first release uses a light design only.

- Main colors:
  - Black: `#000000`
  - Red accent: `#EA4242`
  - Paper background: `#F6F4F1`
  - White: `#FFFFFF`
- The interface uses a subtle clean paper texture.
- UI text uses the Prompt typeface.
- JSON content uses a readable monospace typeface.
- Panels and buttons use thin borders and small, sharper corner radiuses.
- Red is used for errors, focused error locations, repair emphasis, and primary
  attention states.
- Small, useful motion may be used for hover, drawer, error-focus, and result
  transitions.
- Motion must respect the user's reduced-motion preference.

### 5.4 Approved UI Blueprint

The approved UI prototype is:

`doc/ui/rectifier-light-v1.html`

The prototype is a visual and interaction reference. Prototype-only controls,
such as the **TEST STATE** selector and **interactive prototype** label, must
not appear in the product.

#### Source Priority and Prototype Exceptions

When the BRD, PRD, and prototype differ:

1. The BRD controls business, privacy, and repair-safety rules.
2. This PRD controls detailed product behavior.
3. The prototype controls visual layout and interaction direction.

The following prototype behaviors must not be copied:

- Accepting a repair must place repaired JSON in the Result panel. It must not
  replace the original Input JSON.
- Results must be editable in Code view.
- The production Input editor must include line numbers and code folding.
- The production Schema drawer must include Schema upload.
- Disabled explanations must work for keyboard focus, not only mouse hover.
- Production validation must show all reliably located errors. The prototype's
  simple validation behavior is only a demonstration.
- Production repair must follow all repair rules in this PRD. The
  prototype demonstrates only a small repair example.
- The prototype does not show the complete guided ambiguous-choice screen.
  Production must implement it from the Repair Dialog and Ambiguous Repair
  requirements in this PRD.
- The prototype does not prove 10 MB performance. Production must meet the
  performance requirements in this PRD.

#### Typography

- **Prompt** is the required font for the application interface.
- Prompt is used for headings, labels, buttons, tooltips, status messages,
  dialogs, and error explanations.
- JSON, schemas, YAML, XML, CSV, code previews, and line numbers use a readable
  monospace font.
- The fallback UI font order is:
  `Prompt, Trebuchet MS, system-ui, sans-serif`.
- The fallback code font order is:
  `ui-monospace, SFMono-Regular, Consolas, monospace`.

#### Header

- The header shows the Rectifier logo and product name on the left.
- The logo uses a red square containing a `{ }` mark.
- The header shows the privacy message
  **Your JSON stays in this browser** with a privacy lock icon on the right.
- The privacy message is an accessible button that opens a small Browser
  storage popover.
- The Browser storage popover explains that only the latest small workspace is
  saved locally and contains **Clear saved workspace**.
- Clearing the saved workspace requires confirmation and removes persisted
  work without clearing the currently open workspace.
- The header does not contain light/dark theme controls.
- The first-visit sample does not require a permanent **Load example** button
  in the header.

#### Desktop Workspace

- On wide screens, a dark neutral page background and black outer frame may
  surround the light paper workspace, as shown in the approved prototype. This
  is presentation framing, not dark mode.
- The main workspace uses three columns:
  - Wide Input panel on the left.
  - Narrow Action dock in the center.
  - Wide Result panel on the right.
- The Input and Result panels should have similar widths.
- The workspace must use the approved paper background, thin borders, and
  small sharp corner radiuses.

#### Input Panel

- The Input panel header shows:
  - **Input JSON** title.
  - Current automatic-validation status.
  - Upload icon button.
  - Clear icon button.
- Upload and Clear appear on the upper-right side of the Input panel.
- The JSON editor fills the remaining Input panel space.
- On a user's first visit with no saved workspace, the editor contains a small
  nested sample and clearly identifies it as example JSON.

#### Action Dock

- The Action dock header shows **Actions** and the current input state.
- Beautify, Minify, Convert, and Repair JSON use an icon with a visible text
  label.
- Actions appear vertically in this exact order:
  1. **Beautify**
  2. **Minify**
  3. **Convert**
  4. **Repair JSON**
- Below them, a **Convert to** label has three direct buttons: **YAML**, **XML**
  and **CSV**. **CSV** is disabled with a reason unless the JSON starts as an
  object or as a list of objects.
- The dock header shows one state line: Waiting for input, Checking, Stopped,
  Ready, Repair available, Fix by hand or Repaired.
- **Repair JSON** stays separated at the bottom of the Action dock.
- **Repair JSON** uses the red accent only when repair is the next step. When it
  is disabled, or after an accepted repair, it looks like the other buttons.
- **Ctrl+Enter** (**Cmd+Enter** on a Mac) runs Repair JSON when it is available,
  else Beautify. Dialogs and the schema text keep their own keys.
- On phones, a one-line bar above the actions names the number of errors and the
  first line, with **Go to first error**.
- The error list shows one row per error. The selected row shows the explanation.

#### Result Panel

- The Result panel header shows:
  - **Result** title.
  - Current result status.
  - **Code**, **Tree**, and **Object** view controls.
  - Copy icon button.
  - Download icon button.
- Result view controls appear before Copy and Download.
- All five controls are always shown. One that cannot be used is disabled and
  says why. The header wraps to a second line instead of overflowing.
- Before a result exists, the panel shows a centered empty state explaining how
  to create a result.
- Converted YAML, XML, and CSV results hide or disable Tree and Object views.

#### Schema Drawer

- A vertical **SCHEMA** tab is attached to the right edge of the workspace.
- Selecting it opens a drawer from the right side.
- The drawer contains:
  - JSON Schema editor.
  - Schema upload action.
  - Clear action.
  - Check Schema action.
  - Schema result message.
- From 1024px the drawer is a panel under the header, at most 390px wide, above
  the workspace. It is not modal and covers no action button. The **SCHEMA**
  tab covers no control.
- Below 1024px there is no vertical tab. A **Schema** button at the end of the
  Input/Result tab row opens the drawer as a modal sheet over the whole width,
  under the header. Focus stays inside it.
- Opening focuses the schema editor. Escape and the close button close the
  drawer and return focus to the button that opened it. While the drawer is not
  modal, Escape typed elsewhere in the workspace does not close it.
- Schema Check must not appear in the main Action dock.

#### Status and Error Tray

- The tray stays below the three-column workspace.
- It shows:
  - A badge: the error count, a check mark when valid, or "…" while checking.
  - A summary, for example "3 errors", "JSON is valid", "Checking JSON", or
    "No JSON yet" for empty input.
  - One line of detail. With errors it gives the place of the first one.
  - **Go to error** action when an error exists.
- Selecting **Go to error** moves the editor to the first error and shows the
  red caret.
- The error list stays below the summary.
- A refused upload or an input over the size limit shows as a red line inside
  the tray. A refused schema file also shows in the drawer while the drawer is a
  modal sheet and hides the tray.

After the user accepts a repair, the tray folds into one calm block: **Repaired.
The fixed JSON is in Result. Your input still has N errors.** It has two actions:

- **Use as input** puts the result into the Input editor. It is disabled while the
  edited result is invalid JSON.
- **Show errors** opens the error list, where each error reads **Fixed in
  Result**.

The Input panel status reads **Repaired in Result**. An edit of the input brings
the normal tray back.

#### Repair Dialog

- Safe repair opens a centered review dialog.
- The dialog shows original input and proposed result side by side.
- Changed characters are highlighted in red.
- The user can accept or reject the repair.
- Likely repair uses the same dialog with its own title, its own accept button,
  and a box that lists every assumption. Section 8.6 defines them.
- Ambiguous repair uses the same visual style but shows selectable choices and
  an **Edit manually** action.

#### Tooltips and Disabled Actions

- Upload, Clear, Copy, and Download use icon-only buttons with tooltips.
- Enabled icons explain their action.
- Disabled controls explain why they are disabled.
- Disabled explanations must work using mouse hover and keyboard focus.

#### Feedback Messages

- Short successful actions, such as Copy and Download, show a brief toast
  message.
- Errors and repair decisions must not be shown only as temporary toast
  messages. They remain visible in the relevant panel, tray, or dialog.
- Copy shows **Result copied** only after the clipboard accepted the text.
  Download shows **Download started**.
- A failed copy shows no success message. The Result panel shows **Could not
  copy. Select the text and copy it yourself.** until the next action.

#### Mobile Workspace

- On mobile, the three-column workspace becomes a single-column layout.
- Users can switch between Input and Result.
- Action buttons remain reachable in a compact horizontal or wrapped layout.
- Schema, error details, repair dialogs, Copy, and Download remain usable.

## 6. Input Requirements

### 6.1 Paste and Edit

- The Input panel accepts JSON only. YAML, XML, and CSV are output formats, not
  input formats.
- Users can paste or type JSON in the input editor.
- Valid top-level JSON may be an object, array, string, number, boolean, or
  null.
- The input editor supports JSON syntax highlighting.
- The input editor supports line numbers.
- The input editor supports code folding for objects and arrays.
- The input editor supports files up to 10 MB.

### 6.2 Upload

- Users can upload a `.json` file.
- Upload is shown as an icon button with a tooltip.
- Files larger than 10 MB are rejected before processing.
- The rejection message clearly explains the 10 MB limit.
- The limit counts UTF-8 bytes. A typed or pasted edit that would pass it is
  refused: the input and the result stay, and the Status and Error tray shows
  the message.
- A refused upload, for the input or the schema, shows its reason in the Status
  and Error tray and keeps the current document. This covers a wrong file type,
  a file over the limit, and a file the browser cannot read.

### 6.3 Clear

- Users can clear the input using an icon button with a tooltip.
- Clearing input also clears validation errors and generated results.
- Clearing input must not automatically reload the first-visit sample.

### 6.4 First-Visit Sample

- When no saved workspace exists, Rectifier loads this small example:

```json
{
  "name": "John",
  "active": true,
  "contact": {
    "city": "Dhaka",
    "email": "john@example.com"
  },
  "roles": ["editor", "viewer"]
}
```

- The Input panel status clearly says **Example JSON** until the user edits,
  uploads, or clears it.
- The sample behaves like normal valid JSON and can be beautified, minified,
  converted, and inspected.
- CSV conversion demonstrates nested-object flattening with columns such as
  `contact.city` and keeps `roles` as compact JSON in one cell.
- The sample must never replace a saved workspace, pasted JSON, uploaded JSON,
  or edited JSON.

## 7. Validation Requirements

### 7.1 Automatic Validation Behavior

- Validation runs automatically after the user stops editing briefly.
- Validation runs immediately after a file upload.
- Empty input shows a neutral message, not a validation status.
- A schema verdict belongs to the checked input and schema. After either one
  changes, or after a reload, the schema shows as not checked.
- Older validation jobs must not overwrite newer input results.
- Validation reports all syntax errors that can be located reliably.
- Uncertain follow-on errors must not be shown as confirmed errors.
- When the background worker cannot finish a request, the request ends with a
  visible error; nothing stays in a waiting state. A failed check of the input
  shows in the Input panel, the Status and Error tray, and the reasons of the
  disabled actions. A stopped worker is started again with the current input,
  so the next action works without a reload.

### 7.2 Error Presentation

Each reliable syntax error must show:

- A simple human-readable message.
- Line and column when known.
- A highlighted error line or range in the input editor.
- A short explanation of what is wrong.
- Whether a safe repair, a likely repair, or a guided choice is available.

The repair status is text on each error. It says that Repair may fix the
error, that Repair can only suggest a likely fix, that Repair cannot run until
other errors are fixed by hand, or that this error must be fixed by hand. The
text for a likely fix is
`Repair can suggest a fix. Check it carefully.`

When follow-on errors are hidden, the error tray also says
`More errors may appear after you fix this one.` The error count stays the
number of certain errors.

The error list has a limited height, shows 100 errors at a time with controls for
the other pages, and lists at most the first 10,000 errors, which it says.

Examples:

- `Missing comma at line 3.`
- `Expected a colon after "name".`
- `This object is missing a closing brace.`

### 7.3 Error Focus

- When an error is found and the editor does not have focus, Rectifier places
  the caret on the first reliable error.
- Clicking another error focuses that error.
- While the user types, a new error is marked but the caret does not move.
  Without editor focus, the first error is scrolled into view.
- The cursor or caret at the focused error is red.
- The focused error selection uses a visible red highlight.
- Users can move between reliable errors.

## 8. Repair Requirements

### 8.1 Repair JSON Action

- **Repair JSON** appears at the end of the action dock.
- It is available only when invalid JSON matches a supported repair rule that
  may produce a safe, likely, or ambiguous repair path.
- The visible repair flow does not start automatically.
- After invalid JSON is confirmed, automatic validation may classify whether a
  supported repair rule may apply only to decide whether **Repair JSON** is
  available.
- Eligibility classification must not generate, verify, select, preview, show,
  or apply a candidate and must not create a result.
- The visible repair flow begins only after the user clicks **Repair JSON**.
- It must never directly change the original input.
- Repair analysis, safe repair, and likely repair support input up to 10 MB.

### 8.2 Single Safe Repair

When one safe repair exists:

1. The user clicks **Repair JSON**.
2. Rectifier shows a before-and-after preview.
3. Every changed character is highlighted.
4. Rectifier explains the repair in simple language.
5. The user accepts or rejects the repair.
6. After acceptance, Rectifier validates the complete repaired JSON.
7. Valid repaired JSON appears in the result panel.

A repair that adds closing brackets or braces at the end of the input shows a
warning before the user accepts it: the file may have been cut off, and the
last value may be incomplete. Rectifier never closes text that is unfinished at
the end of the input, such as `{"a":1,"b":"hel`, because text may be lost.

When a missing closing bracket or brace could belong in more than one place,
the repair is not single: Rectifier shows each place as a choice, or manual
guidance when there are more than four. It also asks for manual editing when
another place is possible but would need a guess. In `{"x":["a" "b" "c"` the list
can hold three texts, or end after `"a"`, in front of a property `"b"` without its
comma and colon.

A repair may combine several fixes only when exactly one meaning exists. The
user still previews and accepts it. When one of the fixes is likely, the whole
repair is likely and follows section 8.6.

### 8.3 Ambiguous Repair Choices

When multiple supported interpretations exist, safe or likely:

1. Rectifier focuses and highlights the ambiguous location.
2. Rectifier explains that it cannot safely choose the intended meaning.
3. Rectifier shows the supported options as separate selectable choices.
4. Each choice shows:
   - A short label.
   - The resulting JSON structure.
   - A before-and-after preview.
   - The exact characters that will change.
   - Every assumption, when the choice is likely, in the box of section 8.6.
5. The user selects one option or chooses **Edit manually**.
6. Rectifier applies a selected option only after confirmation.
7. Rectifier validates the complete result before showing success.

No choice is selected in advance. A label says what the choice means, for example
`Read " 2" as text`. Rectifier says that a choice preserves the same data only
when that is true.

Examples:

- `[[1,2]`: the missing bracket can stand after `1` or after `2`.
- `["a<line break>" 2,<line break>3]`: the list can start with one text that
  holds a line break, or with two texts that lost their quotes.

Rectifier must not show a choice if that choice requires invented data or an
assumption that it does not name. When a possible meaning cannot be shown, or there
are more than four, Rectifier shows no choice and asks for a manual fix.

A comma, colon, bracket, or brace that seems to be missing may have been typed just
inside the quotes. The whole input is manual, with no choice, when one of its
repairs would add such a character beside a text that has the same one at that edge:

- At its end, when the text stands in front of that place: `{"city": "Dhaka}"`.
  At its start, when the text stands behind it, the same rule applies.
- Spaces at the edge do not count: `{"age: " 30}`. An escape such as `\u003a` and
  another form such as the full-width `：` are the same character.
- Only closers of the same kind may stand between: in `{"a":{"b":"c}"}` the brace in the
  text may belong to the inner object.
- All characters that one place lacks count: `{"a":[{"b":"[x]"` lacks `}]}` there.

When only one place lacks the character, the error list says that it may stand inside the
quotes. The same characters elsewhere change nothing: `{"time": "10:30" "b":1}` has a
safe repair, and so has `["a:" "b"]`, which lacks a comma and not a colon.

### 8.4 Unsupported Repair

When Rectifier cannot create a safe repair, a likely repair, or reliable
choices:

- It highlights the problem.
- It explains why automatic repair is unavailable.
- It asks the user to edit the input manually.
- **Repair JSON** remains disabled when eligibility classification recognizes
  that no supported repair rule applies and explains why on hover.
- If a supported rule appeared possible but full user-triggered analysis cannot
  verify any candidate, Rectifier shows manual guidance without applying a
  repair.

Repair JSON has two limits, so that analysis stays bounded in memory and time:

- Nesting of at most 100,000 open brackets and braces.
- At most 1,000,000 changes. Every kind of change counts, for example one missing
  or extra comma, one missing colon, one stray character, one rewritten string,
  or one removed comment.

Past a limit, **Repair JSON** is unavailable and the user is asked to edit the
input manually. The error list shows the first errors, or says that the input
has too many errors or is nested too deeply to check. Valid JSON is not
affected by these limits.

### 8.5 Supported Repair Rules

#### Safe Rules

Safe repairs may include:

- Adding a missing comma between complete values or properties.
- Removing a trailing comma, and an extra comma after a property of an object.
- Adding a missing colon when the key and value are clear.
- Replacing `=` or `=>` with a colon after a property name: `{"a"=1}`.
- Replacing `;` with a comma between two complete properties or items:
  `{"a":1;"b":2}`.
- Adding a missing closing bracket or brace when only one place is possible:
  `{"a":[1,2}`.
- Replacing single quotes, matching curly quotes, or backticks around a key or
  value with double quotes, and escaping its text where JSON needs it. The
  decoded text stays the same: `{'a':'say "hi"'}`, `{“a”:“b”}`. A quote inside
  that stands beside a structure character stays manual, because `['a","b']` may
  be two texts.
- Replacing a raw tab or another control character inside closed text with its
  escape. Line breaks are a likely repair.
- Adding double quotes around a bare property name: `{name:"John"}`. The name
  starts with a letter, `_`, or `$`, holds only letters, digits, `_`, `$`, and
  `-`, and has its colon or `=`. A name that can also be a value, such as `null`
  or `True`, stays manual. So does a bare name without its comma in front of it,
  because in `{"size":10 px:2}` it may belong to the value, and one behind a
  semicolon, because `{a:1;b:2}` may be code.
- Writing `.5` as `0.5`, `-.5` as `-0.5`, and `+1` as `1`, with every digit kept.
  No other number changes, so `+.5` stays manual. This is never combined with a
  missing comma beside the number.
- Removing a byte order mark, one final `;`, or a Markdown code fence around the
  JSON, and replacing a non-breaking space outside text with a space. A
  non-breaking space between two values, next to a comma or semicolon, or alone
  in empty brackets or braces stays manual. The opening line of the fence is
  ```` ``` ```` or ```` ```json ````, the closing line is ```` ``` ````, and
  nothing else stands around them.
- Correcting other syntax characters only when the user's data remains
  unchanged.

#### Likely Rules

Likely repairs may include:

- Writing `True`, `False`, and `None` as `true`, `false`, and `null` in the place
  of a value.
- Replacing a `//`, `/* */`, or `#` comment outside text with a space. The preview
  shows every removed comment in full, also a comment that holds a property, such
  as `/* "b":2 */`. This is never combined with a missing closing bracket or
  brace.
- Adding a missing closing quote after a property name: `{"name: "John"}`. The
  name ends in front of the last colon, and the value starts directly after that
  colon. Spaces before the colon are not part of the name.
- Adding a missing closing quote at the end of a line when more content follows.
  The line holds no other quote, bracket, or brace after the opening quote, and no
  comma except one at its end. That comma and any spaces at the end are not part of
  the text. A line that ends with a semicolon is manual, because the semicolon can
  stand in the text or behind it.
- Replacing a line break inside text in double or single quotes with its escape.
- Putting complete objects or arrays that each start on a new line into one
  list: `{"a":1}<line break>{"a":2}`. Only spaces and line breaks stand between them.
  Each of them has all of its own brackets and braces.
- Adding the missing outer braces: `"a":1,"b":2`. The first name has its own quotes and
  its colon, no name comes back, and the last property is complete.

These two add brackets or braces, so they are never combined with a comment or with
another missing closing bracket or brace. The list or the braces are one assumption
about the whole input.

When a closing bracket or brace is missing, the first line may as well be a document of
its own, as in `[1,2<line break>[3,4]`. The input is manual when the second line starts
with the same bracket or brace as the first one, directly after a complete value and
without a comma. A list whose items already stand on their own lines, such as
`[<line break>["a"]<line break>["b"]`, is one list and stays a safe repair.

A text whose end is assumed, or that holds a line break, may be a whole property when
it has a colon or an equals sign in it, such as `"age: 5`. A full-width sign and an
escape such as `\u003a` count as well. Such a text is only repaired where it can be
nothing but a value:

- Directly after the colon of a property name: `{"url":"http://a.b<line break>}`.
- As an item of a list that has both of its own brackets in the input:
  `["a: 1<line break>"b: 2<line break>]`.
- As the whole input, where there is nothing else that it could belong to:
  `"a: 1<line break>b"`.

Everywhere else the input is manual. Examples are a property name, a text directly
after another value (`"name": "John"<line break>"age: 5`), a text after an added colon
or after `=`, and a list that has no closing bracket or that may have ended directly
after the text.

After the colon of a name without its closing quote, a quote that touches the next
character is read as an opening quote and nothing else.
So `{"n: "1<line break>}` has one likely repair, `{"n": "1"}`, and it names both
assumptions: the closing quote after `n` and the closing quote at the end of the line.

When the input can also be read in a way that no rule allows, no repair is offered:
in `["Hello, Bob<line break>" 1,<line break>2]` the first text can end on its line,
although that line holds a comma.

#### A Plain Word as a Property Value

`{"a": John}` becomes `{"a": "John"}`. Each word has its own assumption that it
is text. This repair is likely. Quoting the words must produce strict JSON
without any other changes, and every object must have unique property names.

- The property name and its colon are already present. The name is in double quotes.
- The value contains only ASCII letters. The next character after any JSON
  whitespace must be a comma or closing brace. A line break or the end of the input
  alone is insufficient.
- The literal and literal-like words `true`, `false`, `null`, `none`, `nil`,
  `undefined`, `nan`, `inf`, and `infinity` are excluded in any capitalization.
  Two of them joined are also excluded. The same applies to any word one letter
  insertion, deletion, replacement, or adjacent swap away from `true`, `false`,
  or `null`.
- `True`, `False`, and `None` keep their existing repair. Plain words used as
  array items require manual editing.

The repair for a colon or comma typed inside the quotes, such as `{"age:" 30}`, is not
built. That input is manual.

#### Always Manual

These inputs always require manual editing, because data may be missing or the
intended meaning is unclear:

| Input                                     | Example                           |
| ----------------------------------------- | --------------------------------- |
| Literal-like words JSON does not have     | `undefined`, `NaN`, `TRUE`, `...` |
| Unquoted values outside the rule above    | `[John]`, `{"a":John`             |
| A missing item in a list                  | `[1,,2]`, `[,1]`                  |
| A list with commas and semicolons         | `[1,5;2,5]`                       |
| Numbers that are unclear                  | `5.`, `01`, `0x1F`, `1,000`       |
| A changed number beside a missing comma   | `[1 +2]`, `["x" +1]`              |
| A bare name without a comma before it     | `{"a":1 b:2}`, `{a:1;b:2}`        |
| Unknown escapes                           | `"\q"`                            |
| Quotes inside text                        | `"say "hi" now"`                  |
| A missing opening quote                   | `{"a": x"}`, `{name": 1}`         |
| Code around the JSON                      | `cb({...})`, `const x = {...}`    |
| Code as a value                           | `ObjectId("...")`, `"x" + "y"`    |
| One closer too many, or of the wrong kind | `{"a":1}}`, `[1,2}`               |
| Unfinished text at the end of the input   | `{"a":1,"b":"hel`                 |
| A cut file that ends with a comma         | `{"a":1,`                         |
| A comment together with a missing closer  | `{"a":1 // note, "b":2}`          |
| Several values that are no documents      | `1 2`, `"a" 1 2`                  |
| Several documents on one line             | `{"a":1}{"a":2}`                  |
| Several documents with commas between     | `{"a":1},<line break>{"a":2}`     |
| Properties that may be of two objects     | `"id":1,"x":2,"id":3`             |
| Properties with only one outer brace      | `"a":1}`                          |
| A missing character at the edge of a text | `["a","b]"`, `{"age:" 30}`        |

#### Examples

- `{"name":"John" "active":true}` may receive a missing-comma proposal.
- `{'name':'jhon'}` may receive a quote-delimiter proposal.
- `"name" "John"` may show guided choices such as an object property or an
  array of two strings because both choices preserve the user's data.
- `{"name: "John"}` may receive a likely proposal that assumes that the property
  name ends before the colon.
- `{'jhon'}` must require manual editing because the intended structure is
  unclear.

### 8.6 Likely Repair Preview

The plain-word repair names an assumption for each word and shows the original
word and its quoted form.

When one repair exists and it needs an assumption, the steps of section 8.2 apply
with these differences:

- The title is `Review likely repair`. The accept button is
  `Accept likely repair`. **Reject** stays the same.
- A box above the comparison says `Rectifier had to assume something.` and lists
  every single assumption. A count alone is not enough.
- Each assumption shows its line, its column, its full text, and the value before
  and after. Spaces at the end have visible marks.
- Selecting an assumption shows its place in the comparison.
- The box shows 100 assumptions at a time with the page controls of the error
  list.
- The dialog never says that the repair is safe, and the difference from a safe
  repair is not shown by color alone.
- The dialog works with the keyboard and at 320 px width.

## 9. Formatting Requirements

### 9.1 Beautify

- Users can beautify valid JSON.
- The result uses readable indentation.
- The result appears in the result panel.

### 9.2 Minify

- Users can minify valid JSON.
- The result removes unnecessary whitespace.
- The result appears in the result panel.
- Beautify and Minify keep duplicate keys.
- Beautify is refused with an explanation when the output would pass 50 MB.

### 9.3 Invalid Input

- Beautify and Minify are disabled for invalid or empty input.
- Hovering a disabled action explains why it is unavailable.

## 10. Conversion Requirements

### 10.1 Supported Formats

Users can convert valid JSON to:

- YAML
- XML
- CSV

### 10.2 Conversion Rules

- Conversion is disabled for invalid or empty input.
- YAML and XML conversion support any valid JSON value that can be represented
  by the selected format.
- CSV conversion is available for a top-level object or a non-empty top-level
  array of objects.
- Rectifier automatically flattens nested objects into CSV columns.
- Selecting **Convert to CSV** performs flattening automatically and shows the
  CSV in the Result panel. It does not require a separate confirmation dialog.
- CSV conversion never changes the original Input JSON.
- Nested object paths use dot-separated column names. For example,
  `{"user":{"address":{"city":"Dhaka"}}}` creates the column
  `user.address.city`.
- Dots and backslashes already present in JSON keys are escaped in CSV column
  names so different JSON paths cannot silently become the same column.
- If Rectifier cannot create unique column paths, it refuses conversion and
  explains the conflict instead of merging data.
- A top-level object creates one CSV row.
- A top-level array of objects creates one CSV row per object.
- CSV columns are the union of all discovered object paths and keep
  first-seen order.
- A missing field creates an empty CSV cell.
- A JSON `null` value is written as `null` so it is different from a missing
  field.
- Nested arrays stay in one cell as compact JSON. Rectifier does not expand
  nested arrays into extra rows or columns.
- Top-level primitives, empty arrays, and arrays containing non-object rows
  cannot create useful CSV and must show a clear explanation.
- A disabled conversion option explains why it is unavailable on hover.
- Converted output appears in the result panel.
- The output filename and extension match the selected format.
- YAML, XML, and CSV conversion refuse input with duplicate keys and explain
  why.
- XML always has exactly one `<root>` element. A key that is not a valid XML
  name, or that contains `:`, becomes `<item name="original key">`. Array
  entries are repeated `<item>` elements inside the element of their key. Tabs
  and line breaks in the `name` attribute are escaped. Characters that XML 1.0
  cannot hold cause a refusal with an explanation. Known limit: `{"a":[1]}` and
  `{"a":{"item":1}}` give the same XML, because the output is for reading, not
  for conversion back to JSON. XML conversion is refused with an explanation
  when the output would pass 50 MB.
- In CSV, an empty object is written as `{}` in its cell, and an empty key has
  its own column, so `{"":{"x":1}}` creates the column `.x`. When there is only
  one column, an empty cell or column name is written as `""`, so no record is a
  blank line. Objects with no keys at all cannot create CSV and show an
  explanation. CSV conversion is refused with an explanation when the output
  would pass 50 MB.
- In YAML, a number keeps its spelling when YAML 1.1 and 1.2 readers both read
  it as a number; otherwise it is written in an equal form (`1e3` becomes
  `1.0e+3`). A number too large for a double with an exponent (`1e400`) is
  refused.
- YAML output reads back as the same values: a string or key that a YAML 1.1 or
  1.2 reader could take as something else is quoted. YAML conversion is refused
  with an explanation when the output would pass 50 MB.
- CSV records end with LF.

## 11. JSON Schema Requirements

- Schema Check is optional.
- Users can open and close a separate Schema drawer.
- Users can paste, edit, or upload a JSON Schema.
- Schema checking is available only when the input JSON is valid.
- Schema errors use simple messages and show the related data path.
- The drawer names the state in words: not checked, checking, valid, valid with
  warnings, invalid, or check failed. A finished check also names the draft.
- "Check failed" means the input got no verdict: the schema is not valid JSON,
  is not a valid schema, names an unsupported draft, cannot be used (for
  example an unresolved `$ref` or `$async`), or the background worker stopped.
  The reason shows in the drawer, not in the Result panel.
- A change of the schema or the input returns the state to not checked, and an
  answer for the older one is ignored.
- Long lists of errors or warnings show the first 100 and count the rest.
- Schema Check does not change the input or result.
- When unavailable, Schema Check explains why on hover.
- Schema Check supports draft-04, draft-07 and 2020-12. Without `$schema` it
  uses 2020-12. The result names the draft that was used. Other drafts get a
  clear "not supported" message.
- Schema Check still runs when the input or the schema has duplicate keys or
  numbers that JavaScript cannot hold exactly, but it shows a warning that
  names them and never reports a plain "valid".
- Schema Check never guesses. These schemas end in "Check failed" with the
  reason "The schema could not be checked: … is not supported.":
  - a schema that uses `$dynamicRef`, also through the 2020-12 meta-schema
    (`$dynamicAnchor` alone only names a schema and is allowed);
  - a 2020-12 schema that uses both `contains` and `unevaluatedItems`;
  - a schema with a `__proto__` key in `properties`, `patternProperties`,
    `dependencies`, `dependentSchemas`, `dependentRequired`, `$defs` or
    `definitions`;
  - a `multipleOf` check on a number too large to hold.
- A property name, or data under `const`, `enum`, `default` or `examples`, is
  never read as a keyword.
- `multipleOf` is decided on the decimal form of the numbers, without rounding
  tolerance: 19.99 is a multiple of 0.01.
- Under 2020-12, `if` without `then` or `else` still counts what it evaluated
  when it passes, a failed branch counts nothing, and `dependencies`,
  `$recursiveRef` and `$recursiveAnchor` are ignored.
- Under draft-04 and draft-07, `id` and `$id` beside `$ref` are ignored.
- A schema whose references never end fails with "This schema refers to itself
  in a way that cannot be checked."

## 12. Result Requirements

### 12.1 Result Panel

- The result panel starts empty.
- It shows guidance until an action creates a result.
- When invalid input has no result, the empty state directs the user to the
  Status and Error tray for details.
- Results are editable in code view.
- Creating a new result replaces the previous result.

### 12.2 Result Views

JSON results support:

- **Code view:** Editable formatted JSON with code folding.
- **Tree view:** Expandable and collapsible keys, objects, and arrays.
- **Object view:** Expandable and collapsible bordered cards or sections for
  objects, arrays, keys, and values.

For all JSON result views:

- Nested objects can collapse to `{…}`.
- Nested arrays can collapse to `[…]`.
- Tree and Object views show the same collapsed text, and show an empty key as
  `""`.
- Large results must not require rendering every nested item at once.

Converted YAML, XML, and CSV results use code view only.

### 12.3 Copy and Download

- Copy and Download appear as icon buttons in the result panel.
- Each icon has a tooltip.
- Both actions are disabled until a result exists. The reason is
  `Create a result first.`
- Tree and Object are disabled for YAML, XML, and CSV results with the reason
  `Only JSON results have Tree and Object views.`
- Hovering a disabled action explains why it is unavailable.
- Copy places the exact visible result text on the clipboard.
- Download saves the exact visible result text.
- The downloaded extension matches the current result format.

## 13. Disabled Action Requirements

Every disabled button or action must explain why it is disabled when hovered or
focused.

Examples:

- `Paste JSON first.`
- `Requires valid JSON. Fix the syntax error first.`
- `Create a result first.`
- `No safe repair can be proposed. Edit the JSON manually.`
- `CSV requires an object or a non-empty array of objects.`

Disabled explanations must also be available to keyboard and screen-reader
users.

## 14. Browser Storage Requirements

- Rectifier saves only the latest small workspace in the browser.
- Large inputs over 1 MB are not auto-saved so 10 MB processing stays
  responsive.
- The saved workspace includes input, result, result format, and schema when
  used, unless the input is over the auto-save limit.
- New saved work replaces the previous saved workspace.
- Only the input, the result text and format, the schema text, the example
  state, and the cleared state are saved. Validation results and schema
  verdicts are computed again. A broken or old record is read as far as it is
  usable and otherwise ignored.
- A restored workspace and the first-visit sample are validated like any other
  input, so the actions work right after a reload.
- When the storage cannot be read, the sample is not saved over the unknown
  record. Saving starts with the first real edit.
- A workspace or file that loads slowly never replaces newer typing, Clear, or
  a newer upload, for the input and for the schema.
- After a reload, an invalid edited result comes back as text in Code view.
  Tree and Object ask the user to fix it first. The last valid version is not
  saved.
- Rectifier does not provide workspace history.
- Rectifier continues to work when browser storage is unavailable.
- Users can clear the saved workspace from the Browser storage popover in the
  header.
- Clearing saved workspace removes persisted work without clearing the
  currently open workspace.

## 15. Performance Requirements

- Rectifier supports input up to 10 MB.
- Typing, scrolling, and error navigation must remain usable during processing.
- Expensive validation, repair analysis, formatting, conversion, and schema
  checking must not freeze the main interface.
- Only the newest requested processing job may update the interface.
- Large tree and object views render content as needed instead of rendering the
  complete structure at once.

## 16. Accessibility Requirements

- All actions are usable with a keyboard.
- Icon-only buttons have accessible names.
- Disabled reasons are available on hover and keyboard focus.
- Error state is not communicated by color alone.
- Focus states are visible.
- Text and controls meet readable color-contrast standards.
- Motion respects reduced-motion settings.

## 17. Privacy and Security Requirements

- Rectifier has no backend requirement.
- Rectifier does not upload JSON, schemas, or results. Public website analytics
  count page views only, without cookies or custom events, and never send JSON,
  file names, or error text.
- Rectifier does not execute code contained in user data.
- Downloaded content is generated locally.
- User content is treated as text and must not be inserted as executable HTML.

## 18. Out of Scope

The first release does not include:

- User accounts
- Paid features
- Backend processing
- AI repair or free-text repair instructions
- Cloud synchronization
- Collaborative editing
- Workspace history
- Text view
- Automatic selection of an ambiguous repair
- Dark mode

## 19. Acceptance Criteria

Rectifier v1 is accepted when:

- Users can paste, edit, upload, and clear JSON up to 10 MB.
- A first-time user with no saved workspace sees the small example JSON.
- Clearing or replacing the sample does not reload it during that workspace.
- Valid top-level objects, arrays, strings, numbers, booleans, and null are
  supported.
- Validation starts automatically and does not require a Validate button.
- Reliable syntax errors are clearly explained and highlighted.
- The first error is focused with a red caret when the editor does not have
  focus. While the user types, errors are marked and the caret does not move.
- Safe repairs show a preview and require user acceptance.
- Likely repairs are never called safe. Their preview names every assumption, and
  the user must accept it.
- An input that section 8.5 lists as always manual is never repaired.
- Ambiguous repair choices are never selected automatically.
- Users can choose a reliable repair option or edit manually.
- `{'jhon'}` requires manual editing and is never automatically repaired.
- Unsupported repairs clearly explain why manual editing is required.
- Original input stays unchanged after all result actions, until the user clicks
  **Use as input**. Undo then restores it.
- Valid JSON can be beautified and minified.
- Valid JSON can be converted to YAML and XML.
- Top-level objects and non-empty arrays of objects can be converted to CSV.
- Nested objects are automatically flattened into predictable CSV columns.
- Nested arrays remain compact JSON inside one CSV cell.
- Schema Check works from a separate drawer.
- Code, tree, and object views support collapsing JSON sections.
- Copy and Download work after a result exists.
- Every disabled action explains why it is disabled.
- Core processing remains usable for supported 10 MB input.
- Safe and likely repair remain usable for supported 10 MB input.
- The product works on desktop and mobile layouts.
- Core features continue working when browser storage is unavailable.
- All user data stays inside the browser.
