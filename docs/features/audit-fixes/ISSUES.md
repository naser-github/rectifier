# Audit issues and their tests

Issues 1 to 39 come from the audit report of 2026-12-23, shortened here. Issues 40 to 47 come from
`PLAN.md`. "Fixed" means the reported behaviour is gone and, unless the row says otherwise, an automated
test covers it. Unit tests are under `tests/`, browser tests under `e2e/`. Names in quotes are test or
`describe` titles.

Result: 47 fixed, 0 partly fixed, 0 not fixed. Issue 39 is documentation and has no test.

| # | Issue | Status | Covering test |
| ---: | --- | --- | --- |
| 1 | After a typing pause the error text was selected, so the next key deleted it | Fixed | `tests/components/InputEditor.selection.test.tsx` "keeps the selection while the editor has focus"; `e2e/rectifier.spec.ts` "keeps the caret while validation marks an error" |
| 2 | Beautify, Minify and conversions changed values | Fixed | `tests/worker/exactFormat.test.ts` "keeps the exact tokens and order"; `tests/worker/exactConvert.test.ts` "keeps a large integer identical" |
| 3 | Duplicate keys dropped, number-like keys reordered | Fixed. Conversions refuse duplicate keys (D1) | `tests/worker/exactFormat.test.ts`, `tests/worker/exactConvert.test.ts`, `tests/components/App.treeViews.test.tsx` |
| 4 | Repair split one number; data comparison skipped | Fixed | `tests/engine/repairComparison.test.ts` "verifier always compares data", "malformed token" |
| 5 | Ctrl+Z corrupted input | Fixed | `tests/components/App.history.test.tsx`; `e2e/rectifier.spec.ts` "undo restores the exact previous text" |
| 6 | Cleared input returned after reload | Fixed | `tests/components/App.saved.test.tsx` "Clear input"; `e2e/rectifier.spec.ts` "keeps the input empty after Clear" |
| 7 | "Clear saved workspace" could be undone by a pending save | Fixed | `tests/components/App.saved.test.tsx` "Clear saved workspace"; `e2e/rectifier.spec.ts` "does not bring back edits" |
| 8 | Copy and Download differed from the screen | Fixed | `tests/components/App.resultText.test.tsx`; `e2e/rectifier.spec.ts` "Result text on screen is the result" |
| 9 | First visit stayed on "Checking JSON…" | Fixed | `tests/components/App.startup.test.tsx` "validates the sample"; `e2e/app-smoke.spec.ts` "first visit and after a reload" |
| 10 | After reload the actions did nothing | Fixed | `tests/components/App.startup.test.tsx` "validates a restored workspace" |
| 11 | Input over 20,000 characters was cut and read-only | Fixed. Highlighting is off above 1 MB | `tests/components/App.largeInput.test.tsx`; `e2e/performance.spec.ts` "keeps typing within budget" |
| 12 | "Go to error" marked the wrong place beyond the cut | Fixed | `tests/components/App.largeInput.test.tsx` "a 30 KB file"; `e2e/performance.spec.ts` "goes to the error on line 1501" |
| 13 | Deep nesting crashed validation | Fixed. Too large or too deep output is refused | `tests/worker/exactFormat.test.ts` "8,000 levels"; `tests/worker/failures.test.ts` |
| 14 | Failed actions showed nothing | Fixed | `tests/components/App.requests.test.tsx` "App action errors" |
| 15 | Rejected uploads showed no message | Fixed | `tests/components/App.failures.test.tsx` "rejected uploads"; `e2e/app-smoke.spec.ts` |
| 16 | Repair handled one problem at one place | Fixed for supported rules | `tests/engine/repairCoverage.test.ts`; `tests/components/App.repair.test.tsx` "worker to enabled button" |
| 17 | Clear missing commas were refused | Fixed | `tests/engine/repairCoverage.test.ts` "safe:"; `tests/components/App.repair.test.tsx` |
| 18 | `"name" "John"` offered no choices | Fixed | `tests/engine/repairCoverage.test.ts` "two values with no structure" |
| 19 | Repair was slow with many errors | Fixed | `tests/speed/repairWorker.speed.test.ts` (4,000 commas, under 500 ms) |
| 20 | XML was often invalid | Fixed. `{"a":[1]}` and `{"a":{"item":1}}` still give the same XML (D2) | `tests/worker/validOutput.test.ts` "XML output"; `e2e/conversions.spec.ts` |
| 21 | Schema panel said "valid" before any check | Fixed | `tests/components/App.schema.test.tsx` "starts as not checked" |
| 22 | Old schema results stayed after a change | Fixed | `tests/components/App.schema.test.tsx` "late schema answers"; `tests/components/App.startup.test.tsx` "drops the verdict" |
| 23 | A changed schema with `$id` failed; 2020-12 and draft-04 were rejected | Fixed | `tests/components/App.schema.test.tsx` "schema drafts"; `tests/worker/schemaKeywords.test.ts` "draft-04" |
| 24 | Repair preview had no "before" side and no red marks | Fixed | `tests/components/RepairDiff.test.tsx`; `e2e/safety.spec.ts` "Repair dialogs" |
| 25 | Schema opened at the bottom left | Fixed | `e2e/schema-tray.spec.ts` "schema drawer at" |
| 26 | Dialogs did not take or keep focus | Fixed | `tests/components/App.repairDialog.test.tsx`; `e2e/safety.spec.ts` "keeps focus inside" |
| 27 | YAML, XML and CSV editing was broken | Fixed | `tests/components/App.resultText.test.tsx`; `tests/components/ResultPanel.test.tsx` "edits converted output" |
| 28 | Converting from Tree or Object view showed a blank panel | Fixed | `tests/components/App.resultText.test.tsx` "converting from" |
| 29 | Beautify after an invalid edit kept the bad text | Fixed | `tests/components/App.resultText.test.tsx` "Beautify restores valid text" |
| 30 | "Copied" appeared when copy failed | Fixed | `tests/components/ResultPanel.test.tsx` "copy error", "no success toast" |
| 31 | Result controls were missing before a result | Fixed | `tests/components/ResultPanel.test.tsx` "without a result, disabled with its reason" |
| 32 | CSV lost data | Fixed | `tests/worker/validOutput.test.ts` "CSV output"; `tests/components/App.resultText.test.tsx` "inside CSV cells" |
| 33 | Schema text was lost on reload | Fixed | `tests/components/App.startup.test.tsx` "restores schema text"; `e2e/app-smoke.spec.ts` |
| 34 | Only the first error, no explanation or repair status | Fixed. Only reliably located errors are confirmed, and the list is capped | `tests/worker/errorsExplained.test.ts`; `tests/components/ErrorTray.test.tsx` |
| 35 | Empty input and an 11 MB paste stayed on "Checking JSON…" | Fixed | `tests/components/App.startup.test.tsx` "input over 10 MB", "empty input"; `e2e/app-smoke.spec.ts` |
| 36 | Prompt font never loaded; layout differed from the prototype | Fixed. No test compares the look with the prototype; it was checked by screenshots | `e2e/layout.spec.ts` "Prompt font", "framed page"; `e2e/schema-tray.spec.ts` "status tray at" |
| 37 | On phones the Schema tab covered buttons; Beautify did not open Result | Fixed | `e2e/layout.spec.ts` "has one column", "a conversion opens Result"; `tests/components/App.requests.test.tsx` "App on phones" |
| 38 | Tree hid empty keys; collapsed arrays looked like objects; Convert menu ignored Escape | Fixed | `tests/components/result/rowViews.test.tsx`; `tests/components/ActionDock.test.tsx` |
| 39 | `doc/RUN.md` had the wrong port and missing scripts | Fixed | No test, because it is documentation. Commands were run by hand in step 20; the default browser tests need Playwright Chromium, which was not installed |
| 40 | `npm run dev` never validated (Strict Mode) | Fixed | `tests/components/App.strictmode.test.tsx`; `tests/architecture/coldStart.test.ts` (cold start reload) |
| 41 | `[[1,2]` was called safe | Fixed | `tests/engine/repairCoverage.test.ts` "a closer that could be in more than one place" |
| 42 | CSV dropped `__proto__` and wrote function text for `toString` | Fixed | `tests/worker/validOutput.test.ts` "__proto__, toString" |
| 43 | A late action result appeared after the input changed | Fixed | `tests/components/App.requests.test.tsx` "App late answers"; `tests/worker/client.test.ts` |
| 44 | Tree nodes shared an id | Fixed | `tests/components/App.treeViews.test.tsx` |
| 45 | Schema Check accepted a different large number | Fixed with a warning, never a plain "valid" (D8) | `tests/components/App.schema.test.tsx` "schema warnings" |
| 46 | Slow storage loading replaced new input | Fixed | `tests/components/App.startup.test.tsx` "a slow storage read" |
| 47 | Error marks shifted in CRLF files | Fixed | `tests/components/App.largeInput.test.tsx`; `e2e/performance.spec.ts` "line 1501" |

## Fixed in step 20, outside the list

| Item | Test |
| --- | --- |
| Under draft-07, Ajv applied keywords beside `$ref` | `tests/worker/schemaKeywords.test.ts` "keywords next to $ref" |
| Ajv obeyed the OpenAPI `nullable` keyword | `tests/worker/schemaKeywords.test.ts` "OpenAPI nullable" |
| CSV output had no size limit | `tests/worker/csvLimit.test.ts` |
| A cold dev server reloaded the page and lost typed input (`ajv/dist/2020` found late) | `tests/architecture/coldStart.test.ts` |

## Known limits

- Speed limits depend on machine load, although speed tests now run apart from the other tests.
- On the development server under load, one 10 MB upload caused a 710 ms long task (budget 500 ms, phase 2).
- After a reload, the last valid version of an invalid edited result is not restored (D10).
- With input over 1 MB the saved record, including schema text, is removed (as `doc/prd.md` section 14 allows).
