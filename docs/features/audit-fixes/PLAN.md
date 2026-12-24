# Audit fixes plan

Status: approved by the user. Implemented by Claude agents only; where this plan says Codex, a Claude agent did the work.

The audit found 39 issues. The first plan review found 8 more (40 to 47, listed at the end). All unit and
browser tests passed while these bugs existed, so every step starts with a test that fails because of the bug.

The second review changed the step numbers. Steps 0 to 7 kept their numbers. `REVIEW.md` uses the old ones.

## Rules for every step

- Follow `AGENTS.md`. Specs: `doc/brd.md`, then `doc/prd.md`.
- Write the failing test first, confirm the reason, then make the smallest correct fix.
- Every line under Accept needs an automated test, unless it says "Claude checks".
- Never weaken a test. Change an existing test only if it asserts a listed bug; name it in NOTES.
- The Files list is the expected scope. If another file is needed, change it and explain why in NOTES.
- Do not touch `doc/ui/rectifier-light-v1.html`.
- Checks (all steps, independent, so run them in parallel): `npm run lint`, `npm run format:check`,
  `npm run architecture`, `npm run typecheck`, `npm test -- --run`, `npm run build`. All must pass.
- Claude also runs the Playwright tests and checks the behaviour in Chrome after each step.
- One commit per step. The user approves at the end of each phase.

## Product decisions (need user approval)

- D1 Duplicate keys: Beautify and Minify keep them. YAML, XML and CSV refuse with an explanation.
- D2 XML: always exactly one `<root>` element. A key that is not a valid XML name, or that contains `:`,
  becomes `<item name="original key">`. Array entries are repeated `<item>` elements inside the element of
  their key. Tabs and line breaks in the `name` attribute are escaped. Characters that XML 1.0 cannot hold
  cause a refusal with an explanation. Known limit: `{"a":[1]}` and `{"a":{"item":1}}` give the same XML,
  because the output is for reading, not for conversion back to JSON.
- D3 A repair may combine several fixes only when exactly one meaning exists. The user still previews
  and accepts it.
- D4 Schema: support draft-07 and 2020-12. Without `$schema`, use 2020-12. The result names the draft that
  was used. Other drafts get a clear "not supported" message. Changed 2026-12-24: the user asked for
  draft-04 too (package `ajv-draft-04`).
- D5 New packages: `@codemirror/commands` (undo) and `@fontsource/prompt` (self-hosted font).
- D6 One execution report per phase. This is an exception to `AGENTS.md` section 14 and
  `doc/execution-reports/README.md` for this work only. Each phase report has one row for every Codex and
  Claude execution: step, role, run id, model, reasoning level, result, retries, and usage or `Unavailable`
  with the reason. It ends with totals. Waived: task reports, token estimates, retry reserves and price
  calculation.
- D7 While the user types, a new error is marked but the caret does not move. Without editor focus, the
  first error is scrolled into view. This changes `doc/prd.md` 7.3 and 19.
- D8 Schema Check still runs when the input or the schema has duplicate keys or numbers that JavaScript
  cannot hold exactly, but it shows a warning that names them and never reports a plain "valid".
- D9 Output rules. YAML: a number keeps its spelling when YAML 1.1 and 1.2 readers both read it as a number;
  otherwise it is written in an equal form (`1e3` becomes `1.0e+3`). A number too large for a double with an
  exponent (`1e400`) is refused. CSV: records end with LF. Beautify: refuse when the output would pass 50 MB.
- D10 After a reload, an invalid edited result comes back as text in Code view. Tree and Object ask the user
  to fix it first. The last valid version is not saved.
- Added after phase 4: XML and CSV output are refused above 50 MB. `{}` and lists of `{}` are refused for CSV.
  Step 20 adds the CSV limit, removes unused packages and runs speed tests apart from other tests.

## Phase 1: data safety

### Step 0: working baseline (issue 40)
- Build: format `tests/perf-measure.ts`. Create and dispose the worker in one matched lifecycle, so the app
  works under React Strict Mode. Fix both places that create a worker. Start the phase report from D6.
- Files: `tests/perf-measure.ts`, `src/app/App.tsx`, `src/hooks/useWorkerClient.ts`, tests,
  `doc/execution-reports/audit-fixes/phase-1.md`.
- Accept: the production App runs under Strict Mode with an instrumented Worker constructor: exactly one
  live worker after start, `{"a":1}` validates and formats, zero live workers after unmount. Claude checks
  `npm run dev` in Chrome.

### Step 1: requests, action errors, recorded decisions (issues 14, 43)
- Build:
  - Add D1 to D4 and D7 to D10 to `doc/prd.md`.
  - The worker client tracks pending jobs per kind instead of one global latest id. A newer job replaces only
    an older job of the same kind; format and convert count as one kind. Edited-result validation and repair
    validation are separate kinds.
  - An input change or Clear makes all running jobs invalid at once, before the 300 ms wait.
  - Handle the worker `failed` response: store an action error and show it in the Result panel. Keep the
    previous result. Starting an action, changing the input and Clear remove the error at once.
  - On phones the error is visible with and without an existing result.
- Files: `doc/prd.md`, `src/domain/workspace.ts`, `src/state/workspaceReducer.ts`,
  `src/hooks/useWorkspaceController.ts`, `useWorkerClient.ts`, `useProcessingActions.ts`, `useRepairFlow.ts`,
  `src/components/result/ResultPanel.tsx`, `src/components/layout/MobileWorkspaceTabs.tsx`,
  `src/app/App.tsx`, tests.
- Accept:
  - Convert to CSV on `[1,2]` shows "CSV requires an object or a non-empty array of objects."
  - With the real client, `setSource` followed by `validateResult` delivers both answers. Also test
    interleaved source, result, repair, conversion and schema requests.
  - A late success and a late failure are ignored during the 300 ms wait and after Clear.
  - The error disappears before the next answer arrives. A failure keeps the earlier result.

### Step 2: editor never destroys typing; real undo (issues 1, 5)
- Build: automatic validation marks errors but does not move the selection or caret while the editor has
  focus. Without focus (upload, restore) it scrolls to the first error with a collapsed red caret and a
  highlight. "Go to error" also uses a caret plus highlight, not a text selection. Add history, default
  keymap and history keymap to both editors. Each replacement from outside carries a document generation
  number, so the undo history resets even when the new text equals the old text.
- Files: `src/components/editor/InputEditor.tsx`, `InputPanel.tsx`, `errorDecorations.ts`,
  `ResultEditor.tsx`, `src/components/result/CodeResultView.tsx`, `ResultPanel.tsx`,
  `src/domain/workspace.ts`, `src/state/workspaceReducer.ts`, `src/app/App.tsx`, `package.json`,
  `package-lock.json`, tests, `e2e/rectifier.spec.ts`.
- Accept:
  - Playwright: typing `[1, 2`, waiting 800 ms, then `, 3]` gives `[1, 2, 3]`. Replacing all text and
    pressing Ctrl+Z restores the exact previous text.
  - In both editors a user selection survives validation.
  - Undo after upload, restore, Clear and a new action never brings back another document, also when the
    replacement text is identical.

### Step 3: clear and saved workspace (issues 6, 7)
- Build: Clear input updates storage at once, without the 1.5 s wait, and stores a cleared flag so that the
  sample does not reload. Revisions always increase, also after Clear. "Clear saved workspace" cancels a
  pending save and waits for a save in progress before it deletes. It keeps the open workspace. After it,
  nothing is saved until the user really edits; late worker answers must not save.
- Files: `src/hooks/useWorkspacePersistence.ts`, `useWorkspaceController.ts`, `src/domain/workspace.ts`,
  `src/state/workspaceReducer.ts`, tests, `e2e/rectifier.spec.ts`.
- Accept:
  - Clear input, reload immediately: the input is empty.
  - Edit, clear saved, deliver a late worker answer, wait longer than 1.5 s: no write happened. Reload: the
    edited text does not return.
  - A real edit after "Clear saved workspace" is saved again.

### Step 4: repair always compares data (issue 4)
- Build: the verifier always compares original and repaired fingerprints, and always checks that the
  declared edits give exactly the repaired text. The tokenizer reads a malformed number or word (`01`, `1-2`,
  `truefalse`, `1.2.3`) as one invalid token, and an unknown character as an explicit unknown token. No edit
  may touch either, except a quote that an approved quote rule recognises.
- Files: `src/engine/repair/verifyCandidate.ts`, `tokenizer.ts`, `fingerprint.ts`, `rules.ts`,
  `candidates.ts`, `analyzeJson.ts`, tests.
- Accept:
  - Rejected with the fingerprint reason, although the edits replay correctly: `[1,]` to `[1,2]` by an
    insertion, and `[1,]` to `[10]` by a replacement.
  - Rejected because the edits do not match the text: `{"a":1,}` with one removal edit and `{"a":2}`.
  - Removing `,@` from `[1,@]` is rejected, and full analysis of `[1,@]` is manual.
  - Each malformed token gives manual guidance and is not eligible as an object value, inside an array, and
    next to another repairable error. Tokenizer, eligibility and analysis are tested separately.

### Step 5: exact Beautify and Minify (issues 2, 3, 13)
- Build: a pure, iterative JSON reader in `src/engine/json/` that keeps number source text, string source
  text, duplicate keys and key order. Beautify and Minify only change whitespace outside strings and never
  use `JSON.parse` output. Formatting has its own result type with a separate "output too large" failure. The
  50 MB limit (D9) is checked while the text is generated, not after. `diagnostics.ts` becomes safe for deep
  nesting here. Deep test fixtures are built as text, without recursive `JSON.stringify`.
- Files: `src/engine/json/*`, `src/worker/converters.ts`, `json.worker.ts`, `diagnostics.ts`,
  `tests/fixtures/createLargeJson.ts`, tests, `doc/performance.md`.
- Accept:
  - `12345678901234567890`, `1.0`, `1e400`, `-0`, `{"a":1,"a":2}` and `{"b":1,"10":2}` keep their exact
    tokens and order. Escapes such as `\u00e9` and `\/` stay.
  - Through the full worker path, 8,000 levels validate and Minify. Beautify of the same text shows the size
    explanation, not "Cannot format invalid JSON.", and the previous result stays.
  - A fixed 10 MB fixture (array of small objects): the worker finishes Beautify in 5 s. Time until the
    editor shows it, and the output size, are recorded separately in `doc/performance.md`.

### Step 6: exact conversions (issues 2, 3 for YAML, XML, CSV)
- Build: conversions read from the Step 5 reader. Numbers follow D9. Duplicate keys are refused with a
  message that names the key.
- Files: `src/worker/converters.ts`, `json.worker.ts`, `src/domain/workerProtocol.ts`, tests.
- Accept:
  - `12345678901234567890` is identical in all three outputs, also nested. `{"b":1,"10":2}` keeps its order.
  - YAML: `1e3`, `1.0e3`, `-0`, `1E5` and nested numbers come back as numbers in `js-yaml`. The exact text for
    `1e3` is `1.0e+3`. `1e400` is refused with an explanation.
  - Refused: `"a"` with `"\u0061"`, and duplicates inside arrays.

### Step 7: result text on screen is the result (issues 8, 27, 28, 29)
- Build: the result state holds the exact visible text, including invalid edits. The last valid JSON is kept
  separately. Copy and Download use the visible text. A new action always replaces the editor text. YAML, XML
  and CSV are editable text. Editor language and read-only state follow the current format. A non-JSON result
  always uses Code view. A replacement from outside does not call `onChange`. The Result editor uses
  `EditorState.lineSeparator.of("\n")`, so carriage returns inside CSV cells survive.
- Files: `src/domain/workspace.ts`, `src/state/workspaceReducer.ts`, `src/hooks/useWorkspaceController.ts`,
  `src/worker/converters.ts` (CSV record endings), `src/components/result/ResultPanel.tsx`,
  `CodeResultView.tsx`, `src/components/editor/ResultEditor.tsx`, `src/app/App.tsx`, tests,
  `e2e/rectifier.spec.ts`.
- Accept:
  - After an invalid edit the clipboard equals the screen; Beautify again restores valid text.
  - From Tree and from Object, converting to YAML, XML and CSV shows the text. Editing it changes Copy and
    Download for each format.
  - CSV cells with CR, LF and CRLF keep their values through conversion, an edit elsewhere, clipboard and
    downloaded bytes, checked by parsing the CSV.

### Step 8: exact Tree and Object views (issues 2, 3, 44)
- Build: the worker builds the rows from the Step 5 reader, so numbers, order and duplicate keys are exact
  and large parsing stays off the main thread. Row ids are unique. Remove the fallback that renders every row
  when the virtualizer has no measurement; always render a bounded number.
- Files: `src/worker/json.worker.ts`, `src/domain/workerProtocol.ts`, `src/hooks/useWorkerClient.ts`,
  `useWorkspaceController.ts`, `src/components/result/TreeResultView.tsx`, `ObjectResultView.tsx`,
  `treeRows.ts`, `ResultPanel.tsx`, tests, `e2e/rectifier.spec.ts`.
- Accept:
  - `12345678901234567890`, `1.0`, duplicate keys and `{"b":1,"10":2}` look the same as in Code view.
  - `{"a.b":{"x":1},"a":{"b":{"y":2}}}` and duplicate keys open and close independently in both views.
  - Browser: with a 100,000-item array, never more than 200 rows are mounted on first display, tab change,
    scroll and expand.

## Phase 2: startup and large input

### Step 9: startup and reload (issues 9, 10, 33, 35, 46)
- Build:
  - The sample and a restored workspace go to the worker and are validated.
  - Save only durable data: input, result text and format, schema text, example flag, cleared flag. Validate
    stored data on load and ignore broken or old records safely. Keep the 1 MB limit on the input. D10 applies.
  - A failed storage read is different from "nothing saved". After it, the sample is never saved
    automatically; saving starts with the first real edit.
  - A slow storage read or a slow file read never replaces newer typing, Clear or a newer upload. This covers
    the input and the schema.
  - Size is measured in UTF-8 bytes. Too-large typed or pasted input is rejected before the document changes:
    the accepted text, revision and result stay, and the tray shows the size error.
  - Empty input shows a neutral message. Schema text moves from `App.tsx` into the workspace state, with a
    "not checked" state, and the drawer no longer guesses "valid" from an empty error list.
  - Performance tests wait for the uploaded document, not for any "valid" text, and start timing before upload.
- Files: `useWorkspacePersistence.ts`, `useWorkspaceController.ts`, `src/domain/workspace.ts`,
  `workspaceReducer.ts`, `src/lib/files.ts`, `src/components/editor/InputEditor.tsx`, `InputPanel.tsx`,
  `src/components/schema/SchemaDrawer.tsx`, `src/app/App.tsx`, tests, `e2e/app-smoke.spec.ts`,
  `e2e/performance.spec.ts`, `tests/perf-measure.ts`.
- Accept:
  - On first visit all format actions become enabled. After reload, Minify gives a new result.
  - Real reloads restore each converted format, schema text with no verdict, and an invalid edited result as D10 says.
  - A rejected read followed by working writes leaves the saved record unchanged until a real edit.
  - Two uploads that finish in reverse order, an edit during upload and Clear during upload keep the newest
    action, for input and schema.
  - An edit that passes 10 MB, with ASCII and with multibyte text, keeps the accepted document and result.

### Step 10: worker and upload failures (issue 15, rest of 13)
- Build: show the message of a rejected upload in the status tray and keep the current input. Catch
  exceptions in the worker and return `failed`; handle `worker.onerror` and a rejected `file.text()`. Add a
  failed validation state. Every request kind has a defined end after a failure. A crashed worker is
  restarted and gets the current source again.
- Files: `src/app/App.tsx`, `src/worker/json.worker.ts`, `src/hooks/useWorkerClient.ts`,
  `useWorkspaceController.ts`, `src/domain/workspace.ts`, `workspaceReducer.ts`,
  `src/state/actionEligibility.ts`, `src/components/editor/InputPanel.tsx`, `src/lib/files.ts`, tests.
- Accept:
  - `.txt` and 10.5 MB files show their message.
  - After a forced crash, the panel, the tray and the disabled reasons all show the failure, never
    "Checking JSON…" or "Waiting for validation…". The next valid action works without a reload.

### Step 11: full editing for large input (issues 11, 12, 47)
- Build: remove the 20,000 character preview. The editor holds the full text up to 10 MB. Avoid a full string
  copy on every key press where possible, do not encode the full input on every save attempt, and turn off
  costly highlighting above a measured size. Error offsets match the full document for LF, CRLF and CR files
  without changing the original input.
- Files: `InputEditor.tsx`, `errorDecorations.ts`, `useWorkspaceController.ts`, `useWorkspacePersistence.ts`,
  `src/worker/diagnostics.ts`, tests, `e2e/performance.spec.ts`, `tests/perf-measure.ts`, `doc/performance.md`.
- Accept:
  - A 30 KB file is editable and "Go to error" reaches line 1501, in LF, CRLF and CR files.
  - Typing in the real 10 MB file, also near its end, stays inside the 250 ms budget in `doc/performance.md`,
    and the test proves that the text changed there.
  - Uploading a CRLF file and formatting it without edits uses the original text.

## Phase 3: repair

### Step 12: repair coverage and speed (issues 16, 17, 18, 19, 41)
- Build: one token pass finds all fixes, and the verifier reuses it. Combine fixes only when one meaning
  exists (D3); a single candidate is not proof of one meaning. Support a missing comma between any complete
  values, also in arrays and after `}` or `]`. Offer choices for `"name" "John"`. Candidate ids are unique
  within one analysis. Eligibility is classified once per document, never creates a candidate and does not
  disable a repair that analysis can do. The repair request sends only the revision, not the text. Line and
  column positions are computed in one pass.
  A repair that adds closing brackets, braces or quotes at the end of the input stays available, but the
  preview warns that the file may be cut and that the last value may be incomplete (approved with phase 3).
- Files: `src/engine/repair/*`, `src/worker/json.worker.ts`, `src/worker/diagnostics.ts`,
  `src/domain/workerProtocol.ts`, `src/hooks/useWorkerClient.ts`, `useRepairFlow.ts`,
  `RepairChoiceDialog.tsx`, tests and fixtures.
- Accept:
  - `{'a':1,}`, `{"a":1 "b":2 "c":3}`, `[1 2]`, `[{"a":1} {"a":2}]` and `{"a":[1] "b":2}` are safe, each
    tested from worker to enabled button. `{'jhon'}` stays manual.
  - `[[1,2]` offers choices (`[[1,2]]`, `[[1],2]`) or manual guidance, never "safe". Selecting each choice
    applies exactly that choice.
  - Fixture: an array of 4,000 `{"a":1,}` objects. All 4,000 commas are fixed. Validation takes under 500 ms
    and analysis under 500 ms, measured separately.
  - `{"a":1` and `[12` show the cut-file warning before Accept; a repair without added end closers does not.
  - Each rule has safe, refusal and data-preservation tests. Automatic validation never creates candidates.
    No repair request contains source text.

### Step 13: errors explained (issue 34)
- Build: report every reliably located error, never uncertain ones as confirmed. Each error shows message,
  line and column, a short explanation and its own repair status. The highlighted range of each error is
  bounded. The tray has a limited height and stays usable with thousands of errors.
- Files: `src/worker/diagnostics.ts`, `json.worker.ts`, `src/domain/diagnostics.ts`,
  `src/components/errors/ErrorTray.tsx`, `src/components/editor/errorDecorations.ts`, tests, `e2e/rectifier.spec.ts`.
- Accept:
  - `{"a":1 "b":2 "c":3}` shows two missing commas; `{'a':1}` shows no false extra errors.
  - One document with a repairable and a manual error shows a different status for each.
  - Browser, Step 12 fixture: the editor accepts typing, the last error is reachable, and the Step 12 time
    limits still hold.

### Step 14: repair dialogs (issues 24, 26)
- Build: original and proposed text side by side (stacked on phones). Every changed character is marked in
  red with a non-colour cue. Choices show the same comparison. Long text shows the parts around changes. The
  shared Dialog moves focus in and keeps it. Focus afterwards depends on the outcome: Reject and Escape return
  to the control that opened it, Edit manually goes to the input location, Accept goes to a visible Result control.
- Files: `src/components/ui/Dialog.tsx`, `RepairPreviewDialog.tsx`, `RepairChoiceDialog.tsx`,
  `src/hooks/useRepairFlow.ts`, `src/app/App.tsx`, tests, `e2e/safety.spec.ts`.
  Claude writes `DESIGN.md` for this step first.
- Accept:
  - Correct marks for insert, remove, replace, several shifted offsets and a change after 20,000 characters.
  - Browser: accept, reject, choose and edit manually leave the input unchanged and give the exact result.
    Tab stays inside the dialog. The focused element after closing is checked for each outcome.

## Phase 4: convert and schema

### Step 15: valid XML and complete CSV (issues 20, 32, 42)
- Build: XML follows D2. CSV keeps an empty object as `{}` in its cell, never merges an empty key with another
  column, uses safe ordered storage and refuses real column conflicts before writing.
- Files: `src/worker/converters.ts`, `json.worker.ts` (refusal messages), tests.
- Accept:
  - XML is parsed and its structure and values compared: primitive root, arrays, empty containers, `a:b`,
    quotes, `&`, spaces, tab and line break in keys. A forbidden character shows the refusal in the UI.
  - CSV is parsed and compared: `{"":{"x":1},"x":2}` keeps both values; also `__proto__`, `toString`, dots,
    backslashes, number-like keys and an empty last row.

### Step 16: schema check (issues 21, 22, 23, 45)
- Build: states not checked, checking, valid, valid with warning, invalid, error. Any schema or input change
  returns to not checked. A new Ajv instance for each check. Drafts follow D4, warnings follow D8 for both
  documents. A rejected schema upload shows its message. An answer for an older schema or a replaced job is
  ignored and never leaves "checking" on screen.
- Files: `src/worker/schema.ts`, `json.worker.ts`, `src/domain/workerProtocol.ts`, `workspace.ts`,
  `workspaceReducer.ts`, `useWorkspaceController.ts`, `useProcessingActions.ts`, `SchemaDrawer.tsx`,
  `src/app/App.tsx`, tests, `e2e/rectifier.spec.ts`.
- Accept (through the drawer):
  - Each state is reached by a real check. An invalid schema and an unsupported draft give different messages.
  - Both drafts work with a keyword only that draft has. A missing `$schema` uses 2020-12. The same `$id`
    works twice.
  - Warnings, not plain "valid": input `9007199254740992` with `{"const":9007199254740993}`, input `1` with
    `{"const":2,"const":1}`, and a duplicate key in the input only.
  - Editing the schema during a delayed check shows "not checked", and the late answer changes nothing.

## Phase 5: screens and docs

### Step 17: result panel (issues 30, 31, 38)
- Build: header controls are always visible, disabled with a reason. "Copied" only after success, with the
  shared Toast; a failure shows an error. Tree shows empty keys as `""`; collapsed values show `{…}` or `[…]`.
  The Convert menu closes on Escape and when input becomes invalid.
- Files: `src/components/result/*`, `src/components/actions/ActionDock.tsx`, `src/components/ui/Toast.tsx`, tests.
- Accept: with no result, each control is visible and its reason appears on hover and keyboard focus. A
  rejected clipboard write shows an error and never "Copied". Escape closes the menu and returns focus to its
  button. Object view shows the same collapsed text as Tree.

### Step 18: Schema drawer and status tray (issue 25, tray part of 36)
- Build: right-side Schema drawer, status tray with "Go to error", empty state.
- Files: `SchemaDrawer.tsx`, `ErrorTray.tsx`, `InputPanel.tsx`, `src/app/App.tsx`, tests. Claude writes the
  brief in `DESIGN.md` first.
- Accept: the drawer opens on the right at 1440, 1024 and 390 px wide, covers no action button, closes on
  Escape and returns focus. "Go to error" moves the caret to the first error. Claude compares screenshots
  with the brief.

### Step 19: frame, font and phone layout (issues 36, 37)
- Build: prototype frame, local Prompt font, phone layout where nothing is covered. On phones a successful
  action and an accepted repair open Result.
- Files: `src/components/layout/*`, `src/app/App.tsx`, `src/styles/global.css`, `package.json`,
  `package-lock.json`, tests, `e2e/rectifier.spec.ts`. Claude writes the brief in `DESIGN.md` first.
  Found in step 14: Tailwind drops opacity modifiers (`bg-black/5`) on the CSS-variable colours; fix that here.
- Accept: after a clean `npm ci` and a production build, the browser loads Prompt and makes no outside
  request. At 390 and 320 px: no sideways scrolling, every control can be clicked, conversion and accepted
  repair show Result with focus on a visible control, a failed action shows its error. Claude compares
  screenshots with the brief.

### Step 20: docs and full check (issue 39)
- Build: correct `doc/RUN.md`: port 8080, real scripts only, Node `^20.19.0 || ^22.13.0 || >=24.0.0` in the
  prerequisites and in troubleshooting. Remove dead code found during the work. Finish the phase reports.
- Files: `doc/RUN.md`, `doc/performance.md`, `doc/execution-reports/audit-fixes/*`, files with dead code.
- Accept: every command in `doc/RUN.md` and in `AGENTS.md` section 15 runs, plus the Docker build and a
  request to port 8080. Every issue from 1 to 47 is listed with the test that covers it.

## Issues added by the first plan review

- 40 (high, epic 01) `npm run dev` never validates: Strict Mode disposes the only worker. Proven.
- 41 (critical, epic 02) `[[1,2]` is called safe although two structures are possible. Proven.
- 42 (critical, epic 06) CSV drops the `__proto__` key and writes JavaScript function text for a missing `toString`. Proven.
- 43 (high, epic 04) A late action result can appear after the input changed. Traced in code.
- 44 (medium, epic 07) Tree nodes can share an id, so opening one changes another. Proven.
- 45 (medium, epic 06) Schema Check accepts a different large number. Proven.
- 46 (high, epic 04) Slow storage loading can replace new input. Traced in code.
- 47 (medium, epic 03) Error marks shift in CRLF files. Traced in code.

## Review decisions

Round 1 (31 findings):
- Accepted: 1 to 10, 12 to 26, 28 to 31.
- Partly accepted: 11 (exact number text is kept in YAML; reader precision is outside our output) and
  27 (warning, D8, instead of refusing the check).

Round 2 (30 findings):
- Accepted: 1 to 15, 17 to 27, 29, 30.
- Partly accepted: 16 (the report format is now defined, but estimates and price calculation are waived in
  D6) and 28 (namespace-safe names and escaping are added; the array and `item` key overlap is a stated limit
  in D2).
- Proven by running: 2, 5, 6, 8, 10, 15, 19, 24, 28, 30. The others were checked by reading the code.
