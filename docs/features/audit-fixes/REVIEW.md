## Blocking issues

1. **The first 17 steps cannot pass the required formatting check.**  
   **Problem:** The plan requires `npm run format:check` after every step but postpones formatting `tests/perf-measure.ts` until Step 18. I verified that this file currently fails the repository's Prettier configuration.  
   **Why it matters:** Step 1 cannot meet its exit criteria.  
   **Suggested fix:** Move the existing formatting correction into a prerequisite step and establish a passing baseline before implementation.

2. **Step 5 depends on Step 9.**  
   **Problem:** Step 5 requires formatting 8,000 nested levels. `src/worker/json.worker.ts` calls `parseDiagnostics()` before formatting becomes available. I reproduced a stack overflow at 8,000 levels in `src/worker/diagnostics.ts`.  
   **Why it matters:** An iterative formatter alone cannot make this input usable through the application. Step 9 even permits a depth limit that could contradict Step 5.  
   **Suggested fix:** Move depth-safe validation before Step 5. Require successful validation, Beautify and Minify through the worker at 8,000 levels.

3. **D6 conflicts with mandatory execution reporting.**  
   **Problem:** D6 proposes one report per phase, while `AGENTS.md` §14 and `doc/execution-reports/README.md` require task-level reporting. Step 1 records only D1–D4.  
   **Why it matters:** The plan simultaneously requires following the existing workflow and departing from it.  
   **Suggested fix:** Explicitly establish the approved reporting exception before implementation, including how individual execution costs, retries and reviews will be recorded.

## Phase 1 — Data safety

4. **Steps 1 and 7 leave stale successful responses unguarded.**  
   **Problem:** `src/hooks/useWorkerClient.ts` advances its current revision only when `setSource()` runs. `src/hooks/useWorkspaceController.ts` debounces that call by 300 ms. Meanwhile, `src/state/workspaceReducer.ts` accepts `SET_RESULT` without checking its revision.  
   **Why it matters:** A conversion or formatting response can restore an old result after input changes or Clear. Increasing revisions alone does not prevent this.  
   **Suggested fix:** Invalidate outstanding actions immediately on input changes and guard every response against the current revision and job ID. Add tests that deliver successful and failed responses during the debounce window and after Clear.

5. **Step 1 does not establish when an action starts.**  
   **Problem:** `src/hooks/useProcessingActions.ts`, omitted from the file list, sends requests directly to the client without dispatching an action-start event.  
   **Why it matters:** The controller cannot reliably clear an earlier action error when the next action starts. The acceptance test also checks neither previous-result preservation nor error lifetime.  
   **Suggested fix:** Add an action-start transition and test failure with an existing result, subsequent action initiation, input changes and stale failures.

6. **Step 2 contradicts the current focus requirements and under-tests undo.**  
   **Problem:** `doc/prd.md` §§7.3 and 19 require automatic first-error focus and a highlighted selection. Step 2 changes that behavior without updating those requirements. Its acceptance test covers only ordinary input undo.  
   **Why it matters:** Result undo, external document replacement, previous-document history leakage and selection preservation can remain broken.  
   **Suggested fix:** Update the PRD first. Test both editors, active selections, upload, restore, Clear, replacement by a new action and undo after each replacement. Verify the actual caret position and highlight in a browser.

7. **Step 3 can re-save a workspace after deletion.**  
   **Problem:** `src/hooks/useWorkspaceController.ts` calls `save(state)` on every state change. A validation response arriving after `clearSaved()` can schedule another save without a user edit.  
   **Why it matters:** Cancelling an existing timer and waiting for an in-progress write does not prevent subsequent automatic writes.  
   **Suggested fix:** Suspend persistence until a genuine user edit occurs. Test delayed validation and action responses after deletion, wait beyond the debounce interval, then reload. Also test Clear followed by immediate reload before a debounced write could finish.

8. **Step 4's acceptance criteria already pass on the broken implementation.**  
   **Problem:** I verified that `01`, `1-2`, `truefalse` and `1.2.3` already produce manual analysis and ineligible worker responses as standalone inputs. However, `{"a":01}` and `{"a":1-2}` produce eligible, ambiguous repairs.  
   **Why it matters:** The proposed tests can pass without fixing malformed-token splitting.  
   **Suggested fix:** Test malformed tokens inside objects, arrays and combined repairs. Assert tokenizer output, eligibility and full analysis independently.

9. **Step 4 does not directly test the fingerprint bypass.**  
   **Problem:** `src/engine/repair/verifyCandidate.ts` skips fingerprint comparison whenever edits exist. I verified that it accepts `{"a":1,}` becoming `{"a":2}` when supplied with only a trailing-comma removal edit.  
   **Why it matters:** All four tokenizer examples could be fixed while the verifier still accepts modified data.  
   **Suggested fix:** Add direct verifier tests with non-empty syntax edits and changed, reordered, deleted or re-escaped data. Also require the declared edits to reproduce the supplied repaired text exactly.

10. **Step 5 has an undefined performance target and an output-size risk.**  
    **Problem:** `doc/performance.md` specifies validation, repair analysis, responsiveness and long-task budgets. It contains no formatting-time budget. Pretty-printing deeply nested JSON also produces output that grows quadratically with nesting depth.  
    **Why it matters:** An iterative implementation can still exhaust memory or freeze the result editor. The 10 MB acceptance criterion has no defined formatting measurement.  
    **Suggested fix:** Define formatting and display budgets, measure generated output size, and establish explicit handling for excessive output expansion. Include escaped strings and Unicode escape spelling in exact-token tests.

11. **Step 6's YAML acceptance criterion can pass despite numeric corruption.**  
    **Problem:** The plan permits refusal of unsafe YAML numbers but requires the large ID in all three outputs. I verified that the installed `js-yaml` reads `12345678901234567890` as `12345678901234567000`.  
    **Why it matters:** Matching output text does not establish numeric preservation. Quoting the number also changes its type.  
    **Suggested fix:** Define the supported YAML numeric semantics and expected refusal behavior. Test round-trip value and type, nested large numbers, escaped-equivalent duplicate keys such as `"a"` and `"\u0061"`, and duplicate keys inside arrays.

12. **Step 7 leaves lossy Tree and Object rendering in place.**  
    **Problem:** `src/components/result/TreeResultView.tsx` and `src/components/result/ObjectResultView.tsx` use `JSON.parse`. `src/components/result/treeRows.ts` uses `Object.entries` and `JSON.stringify`. These files are absent from Step 7.  
    **Why it matters:** Code view can preserve duplicate keys, large integers and source order while the other views silently lose or change them. Parsing also remains on the main thread.  
    **Suggested fix:** Use a worker-produced representation that preserves the Step 5 reader's information. Test consistency across all three views, including duplicate keys, numeric-looking keys, large numbers and invalid edits.

13. **Step 7 does not isolate result-edit validation from repair validation.**  
    **Problem:** `src/hooks/useWorkspaceController.ts` treats any unmatched result-validation response as repair validation. `src/hooks/useRepairFlow.ts` consumes the validation without matching its job ID. `src/components/editor/ResultEditor.tsx` also reports externally dispatched document replacements through its change listener.  
    **Why it matters:** Programmatic edits can launch unintended validation, and unrelated validation responses can affect repair acceptance.  
    **Suggested fix:** Suppress external-change callbacks, associate validation jobs with their purpose and revision, and match the exact pending repair job. Add `src/hooks/useRepairFlow.ts` and `src/app/App.tsx` to the step. Test rapid edits, action replacement, format changes, Copy and Download.

## Phase 2 — Startup and large input

14. **Step 8 can overwrite user input during asynchronous startup.**  
    **Problem:** `src/hooks/useWorkspaceController.ts` applies the IndexedDB load result unconditionally when it arrives.  
    **Why it matters:** Typing, uploading or clearing before storage finishes loading can be overwritten by the sample or saved workspace, violating `doc/prd.md` §6.4.  
    **Suggested fix:** Track whether the user has already modified the workspace. Test delayed successful and failed storage reads against typing, upload and Clear.

15. **Step 8 misses the development worker lifecycle failure.**  
    **Problem:** `src/app/main.tsx` enables React Strict Mode. `src/app/App.tsx` creates its worker client in a state initializer and disposes it during effect cleanup without recreating it during effect setup.  
    **Why it matters:** Strict Mode's development effect replay can leave the application using a terminated worker. `playwright.config.ts` runs the production build, so its tests will miss this.  
    **Suggested fix:** Make worker creation and disposal a matched lifecycle. Verify first-visit validation and subsequent actions under Strict Mode and the development server.

16. **Step 8 cannot verify schema persistence before Step 15.**  
    **Problem:** `src/app/App.tsx` keeps schema text in local state, separate from `WorkspaceState.schemaText`. Step 8 requires saving schema text, but Step 15 moves it into workspace state.  
    **Why it matters:** A persistence implementation can pass its own tests while saving an empty schema from the real application. Step 8 also leaves restoration of invalid edited results and their last valid JSON undefined.  
    **Suggested fix:** Move schema state ownership into Step 8. Define restoration behavior for invalid results, preserve the 1 MB auto-save limit, and test actual reloads with edited schemas, invalid results and converted formats.

17. **Step 9 does not define recovery from worker failures.**  
    **Problem:** `src/domain/workspace.ts` has no failed validation state. `src/hooks/useWorkspaceController.ts` and `src/state/workspaceReducer.ts` need transitions that terminate pending validation and repair analysis. These files are omitted.  
    **Why it matters:** Returning `failed` can leave validation or repair permanently pending. A crashed worker can also lose its stored source.  
    **Suggested fix:** Define failure transitions for every request kind, restart unusable workers and restore the current source before retrying actions. Test recovery with a subsequent valid operation. Cover rejected `file.text()` promises in `src/lib/files.ts` as well.

18. **Step 10 omits line-ending offset mismatches.**  
    **Problem:** CodeMirror normalizes document line breaks, while `src/worker/diagnostics.ts` calculates offsets against the original source. Its position calculation counts only `\n` as a line break.  
    **Why it matters:** CRLF uploads can shift error decorations by one character per preceding line. CR-only files can produce incorrect line numbers. Removing the preview does not fix either problem.  
    **Suggested fix:** Establish consistent offset mapping while preserving original input. Test LF, CRLF and CR files with errors beyond the previous preview boundary.

19. **The large-input performance tests can measure the wrong document.**  
    **Problem:** `e2e/performance.spec.ts` and `tests/perf-measure.ts` wait for generic “JSON is valid” text. After Step 8, the sample can already satisfy that condition. The existing responsiveness test types into the initial document.  
    **Why it matters:** Validation measurements can finish before the uploaded file is processed, and responsiveness can pass without editing 10 MB.  
    **Suggested fix:** Wait for a document-specific validation completion. Measure actual edits in the full 10 MB editor, including edits near the end, and verify the resulting content. Include `src/hooks/useWorkspacePersistence.ts` in performance work because it currently encodes the entire input on every save attempt.

## Phase 3 — Repair

20. **Step 11 equates finding one candidate with proving one meaning.**  
    **Problem:** `src/engine/repair/analyzeJson.ts` returns `safe` whenever exactly one candidate is generated. I verified that `[[1,2]` currently produces `[[1,2]]` as safe, although `[[1],2]` also preserves the data tokens through a single closing-bracket insertion.  
    **Why it matters:** Combined repairs increase the number of possible interpretations. A deterministic scanner can silently choose one while overlooking alternatives.  
    **Suggested fix:** Require structural ambiguity checks before classifying a repair as safe. Add nested missing-delimiter cases and combinations containing ambiguous adjacent values. Require choices or manual guidance whenever uniqueness cannot be established.

21. **Step 11 does not address the complete performance bottleneck.**  
    **Problem:** `src/engine/repair/verifyCandidate.ts` tokenizes the entire input separately for every edit. `src/worker/diagnostics.ts` scans from the start for each error position. `src/worker/json.worker.ts` invokes eligibility classification for each confirmed diagnostic.  
    **Why it matters:** A single-pass candidate generator still leaves quadratic work elsewhere. Step 12 increases the number of confirmed diagnostics and can worsen this.  
    **Suggested fix:** Reuse token ranges and fingerprints, compute positions in one pass, and avoid repeated whole-document classification. Benchmark a defined fixture containing 4,000 separate repairable trailing commas, assert all 4,000 corrections, and measure validation and analysis separately.

22. **Steps 11 and 12 do not fully connect diagnostics to eligibility.**  
    **Problem:** `"name" "John"` currently produces `json.end-of-file-expected`, which `src/engine/repair/analyzeJson.ts` does not support. `src/worker/json.worker.ts` derives overall eligibility from the first confirmed diagnostic and assigns individual repair states using whole-document checks. Step 12 omits that worker file.  
    **Why it matters:** New engine repairs can remain inaccessible in the UI. Multiple diagnostics can also receive misleading repair statuses.  
    **Suggested fix:** Coordinate diagnostic recognition, location-specific eligibility and overall eligibility. Test the complete worker-to-button path for every new repair, including the two-string ambiguous case. Verify automatic validation never invokes candidate generation.

23. **Step 13 has no acceptance criteria for accurate previews or confirmation.**  
    **Problem:** `src/components/errors/RepairPreviewDialog.tsx` currently truncates at 20,000 characters. `e2e/rectifier.spec.ts` opens a dialog without accepting a safe repair, and its ambiguous test conditionally accepts any dialog as success.  
    **Why it matters:** Incorrect change offsets, omitted edits, automatic selection and failed application can all escape detection.  
    **Suggested fix:** Require tests for insertions, removals, replacements, multiple offset shifts and changes beyond 20,000 characters. Exercise acceptance, rejection, explicit choice selection, manual editing and focus restoration. Verify unchanged input and the exact final result.

## Phase 4 — Conversion and schema

24. **Step 14's XML acceptance checks structure without checking preservation.**  
    **Problem:** An output consisting only of `<root/>` satisfies the stated parsing and root-count requirements. D2 also leaves namespace-like keys, attribute escaping and whitespace normalization unspecified.  
    **Why it matters:** XML can parse successfully while losing keys, values or array structure. A key such as `a:b` can introduce an unbound namespace prefix.  
    **Suggested fix:** Assert the parsed structure and values for primitive roots, arrays, empty containers, invalid names, colons, quotes, ampersands and whitespace in keys. Test explicit refusal of unsupported XML characters and verify the error reaches the UI.

25. **Step 14 misses CSV data loss from JavaScript object keys and empty rows.**  
    **Problem:** `src/worker/converters.ts` uses ordinary objects and `col in row`. I reproduced `{"__proto__":1,"name":"a"}` losing its first field and a missing `toString` field becoming JavaScript function text. Its duplicate-column check runs after overwriting values.  
    **Why it matters:** Valid JSON can silently lose data or acquire invented cell contents. Removing the final newline can also damage a legitimate empty final row.  
    **Suggested fix:** Use explicit ordered columns and safe row storage. Detect conflicts before assignment. Test prototype-named keys, empty paths, escaped dots and backslashes, numeric keys, empty objects and final empty rows. Parse the CSV and assert exact headers, cells and row counts.

26. **Step 15 leaves schema checks vulnerable to stale responses.**  
    **Problem:** `src/domain/workerProtocol.ts` identifies schema responses by input revision and job ID. Editing the schema does not change the input revision. `src/hooks/useProcessingActions.ts` discards the returned job ID. Both files are omitted.  
    **Why it matters:** A completed check for an old schema can overwrite the new “not checked” state. Another worker request can also supersede a schema job and leave the UI checking indefinitely.  
    **Suggested fix:** Track the pending schema job and schema version, invalidate both on edits, and handle supersession. Test delayed responses after schema edits, upload, Clear and input replacement.

27. **Step 15 leaves precision and draft behavior unverified.**  
    **Problem:** `src/worker/schema.ts` parses both documents using `JSON.parse`. I verified that `9007199254740993` passes a schema containing `{"const":9007199254740992}`. Creating a fresh Ajv instance does not fix this. The plan also lacks acceptance cases for draft-specific behavior.  
    **Why it matters:** Schema Check can report false success, including after the formatting and conversion fixes preserve the original numbers.  
    **Suggested fix:** Define handling for values that Ajv cannot represent accurately. Test distinct large integers, duplicate keys, both supported dialects using dialect-specific keywords, unsupported drafts, absent `$schema`, invalid schemas and repeated `$id` values.

## Phase 5 — Screens and documentation

28. **Steps 1 and 17 can leave action errors inaccessible on mobile.**  
    **Problem:** `src/app/App.tsx` hides Result on the Input tab, and `src/components/layout/MobileWorkspaceTabs.tsx` disables Result when no result exists. A failed first conversion creates an error without a result.  
    **Why it matters:** The user can receive no visible explanation and have no way to access it.  
    **Suggested fix:** Make action errors accessible independently of result existence. Test failure before the first result, failure with a previous result, successful conversion and accepted repair at phone widths.

29. **Step 16 omits collisions in expandable result paths.**  
    **Problem:** `src/components/result/treeRows.ts` builds IDs by concatenating keys with dots. `{"a.b":{"x":1},"a":{"b":{"y":2}}}` produces identical IDs for two distinct nodes.  
    **Why it matters:** Expanding or collapsing one node can affect another. Duplicate keys preserved by Step 5 introduce additional collisions.  
    **Suggested fix:** Use unambiguous structural identifiers that distinguish key segments and duplicate occurrences. Test independent expansion in both Tree and Object views.

30. **Step 17 omits the dependency lockfile.**  
    **Problem:** Installing `@fontsource/prompt` changes `package-lock.json`, but the step lists only `package.json`. `Dockerfile` installs dependencies with `npm ci`.  
    **Why it matters:** A manifest-only change can break clean installations and the Docker build.  
    **Suggested fix:** Include `package-lock.json` and verify a clean installation and production font loading in Step 17.

31. **Step 18 leaves incorrect runtime prerequisites in the run guide.**  
    **Problem:** `doc/RUN.md` recommends Node.js 18 or later. The locked Vite version requires `^20.19.0 || >=22.12.0`, and other locked development dependencies also exclude Node.js 18.  
    **Why it matters:** Users following the corrected guide can still encounter installation or execution failures.  
    **Suggested fix:** Update both prerequisite and troubleshooting sections to a supported Node.js range, and verify the documented commands against a clean installation.