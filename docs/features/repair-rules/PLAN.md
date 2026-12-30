# Repair rules plan

Status: reviewed twice by Codex on 2026-12-27. `REVIEW.md`: 18 findings, all accepted, 6 and 7 in a smaller form.
`REVIEW-2.md`: 15 findings, all accepted. Its verdict was that phase 1 could not start; the plan now contains the
changes it asked for. The user approved R1 to R9 on
2026-12-27 and asked for all phases to run without a stop between them. Each review uses
the line numbers of the draft that it read.

## Why

60 common kinds of broken JSON were run through the real engine on 2026-12-27. Repair JSON fixed 6. All 6
were correct, so the engine is safe, but it refuses too often. Many error messages also do not name the real
mistake: for `"name: "John",` the app points at `John` and not at the missing quote after `name`.

| Outcome over the 60 cases | Today | After phase 2 | After phase 3 |
| --- | --- | --- | --- |
| Safe repair | 6 | 24 | 24 |
| Likely repair (new) | 0 | 0 | 12 |
| Fix by hand | 54 | 36 | 24 |

The numbers after phase 2 and 3 are targets. `CASES.md` lists every case with its target. Step 1 turns it into a
test.

## Decisions (approved)

- R1 **Meaning of "data".** Data is the meaning of each key and value: the decoded text of a string, the exact
  digits of a number, true, false and null, the type of each value, and their order. The way it is written is
  not data. So `'a'` and `"a"` hold the same data. Today the rule protects the exact source characters.
- R2 **New level: likely repair.** A likely repair rests on a named assumption, such as "the text ends at the
  end of the line". It is never called safe. The preview names every assumption, and the user must accept it.
  One likely fix makes the whole repair likely. A repair is called safe only when no likely rule gives another
  meaning. For `{"a: " 1,<line break>"b":2}` the name can be `a: ` or `a`, so the user chooses. Today it is
  called safe. **Changed by the final review (2026-12-29):** this input is manual, because the missing colon may
  be the one in the text (PRD 8.3).
- R3 **Numbers.** `.5` becomes `0.5` and `+1` becomes `1`. No other number changes. `5.`, `01`, `0x1F` and
  `1,000` stay manual, because a digit may be missing or the intended value is unclear. A changed number is
  never combined with a missing comma beside it: `[1 +2]` and `["x" +1]` may be sums, so they stay manual.
- R4 **Unfinished text at the end of the input stays manual.** `{"a":1,"b":"hel` may have lost text.
- R5 **Comments.** Removing a comment deletes words that the user wrote, so it is a likely repair, and the
  preview shows every comment that will be lost, in full. It is never combined with a missing closer:
  `{"a":1 // note, "b":2}` stays manual, because the comment may hide a property.
  A property inside a comment that has its own end (`/* "b":2 */`) is removed, and the preview shows it.
- R6 **Always manual:** `undefined`, `NaN`, `TRUE`, `...`, `{"a":John}`, `[1,,2]`, unknown escapes such as
  `\q`, quotes inside text (`"say "hi" now"`), a missing opening quote, `cb({...})`, `const x = {...}`,
  `ObjectId("...")`, `"x" + "y"`, and one closer too many or of the wrong kind (`{"a":1}}`, `[1,2}`).
  The `{"a":John}` part of R6 is replaced by the plain-word property value rule in `docs/features/repair-likely-2/PLAN.md`.
- R7 **Reports.** This work gets its own exception to `AGENTS.md` 1, 2.1 and 14 and to `doc/agent-workflow.md` on
  reporting: one execution report per phase, with one row per agent run (role, model, reasoning, result, usage
  or `Unavailable`). No task reports, epic reports, token estimates or price calculation. Step 0 writes the
  exception into both files.
- R8 **Who builds and reviews.** Claude agents only. Tier A work (repair engine, contracts, verifier, all code
  and repair-safety reviews) uses Opus with high reasoning. Tier B work (screens, UI review) uses Sonnet with
  medium reasoning. The builder never reviews its own step.

  | Steps | Workflow | Reviews before the commit |
  | --- | --- | --- |
  | 0 | documentation | requirements |
  | 1 | normal | requirements, code |
  | 2 | repair-sensitive UI | requirements, code, repair safety, UI |
  | 3 | UI with a shared contract | requirements, code, UI |
  | 4a, 4b, 5, 6, 7, 9, 10, 11 | repair-sensitive | requirements, code, repair safety, and UI for changed messages |
  | 8 | repair-sensitive UI | requirements, code, repair safety, UI |
  | 12 | release checks | requirements, code, repair safety |

- R9 **A line break inside text is likely, not safe.** `["a,<line break>" 2,<line break>3]` can mean the text
  `a,` with a line break, or two texts that lost their quotes. When both readings work, the user chooses.
  **Changed by the final review (2026-12-29):** this input is manual, because the missing comma may be the one in
  the text (PRD 8.3). `["a<line break>" 2,<line break>3]` still gives the choice.

## Rules for every step

- Follow `AGENTS.md`. Specs: `doc/brd.md`, then `doc/prd.md`.
- Write the failing test first, confirm the reason, then make the smallest correct change.
- Every repair rule needs four tests: it repairs, it refuses an unsafe neighbour, it keeps the data, and the
  button is enabled from the worker without creating a candidate.
- Never weaken a test. A test may change only as the table "Tests that change" says. Name it in NOTES.
- The search never decides that a repair is right. The verifier decides, with its own reading of the input.
- A step that adds a rule also adds the verifier check for it, and forged repairs that the check must reject.
- `src/engine/repair/limits.ts` counts every new kind of change, so the limits still hold.
- The limits are checked inside each search as well, because a second reading of the input can hold more changes
  than the first count saw.
- Do not touch `doc/ui/rectifier-light-v1.html`.
- Checks: `npm run lint`, `npm run format:check`, `npm run architecture`, `npm run typecheck`,
  `npm test -- --run`, `npm run build`, then the Playwright tests. All must pass.
- One commit per step. The user is told when all phases are done.

## Phase 1: rules and messages

### Step 0: write the rules down
- Build: put R1 to R7 and R9 in the specs before any code. `doc/brd.md` 7.6, 9, 10 and 11: the definition of data, and
  the likely level (9 to 11 now forbid every guess). `doc/prd.md` 4.3, 4.4, 7.2, 8.1 to 8.5 and 19: the rule list with
  examples, the likely preview, the repair status texts. `AGENTS.md` 4, 10 and 14: the engine returns safe,
  likely, ambiguous or manual, and the reporting exception.
- Files: `doc/brd.md`, `doc/prd.md`, `AGENTS.md`, `doc/agent-workflow.md`.
- Accept (Claude checks): no sentence still forbids what R1 to R5 and R9 allow, and every R6 case is listed as
  manual.

### Step 1: the 60 cases as a test
- Build: the table of `CASES.md` as a fixture: id, exact input, whether the button is enabled today, the outcome
  today, the repaired text, and later the assumptions. Each later step changes only the rows it owns, so an
  unplanned change of any other row fails the test.
- Files: `tests/fixtures/broken-json-cases.ts`, `tests/engine/brokenJson.test.ts`.
- Accept: 60 rows, 6 safe and 54 manual, and the same 6 enabled. For safe rows the exact text is compared.

### Step 2: name the real mistake
- Build: new problems in the error search, each with its own message, explanation and place.

  | Input | Message | Place |
  | --- | --- | --- |
  | `"name: "John"` as a property | `A closing quote may be missing after "name".` | the quote before `name` |
  | text that runs over the end of its line | `A closing quote may be missing on this line.` | its opening quote |
  | `True`, `False`, `None` | `JSON writes this as true.` (or `false`, `null`) | the word |
  | `undefined`, `NaN`, `Infinity` | `JSON has no undefined.` (or the other word) | the word |
  | `{a:1}` | `The property name "a" needs double quotes.` | the word |
  | curly quotes, backticks | `Use straight double quotes here.` | the quote |
  | `=`, `=>`, `;` | `JSON uses a colon here.` or `JSON uses a comma here.` | the character |
  | `# note` | the existing comment message | the `#` |
  | `{"a" 1}` | `Expected a colon after "a".` (promised in PRD 7.2) | as today |

  A name in a message is cut at 40 characters, and line breaks in it are shown as spaces.

  Also replace the separate comment search (`blankComments`) with one reader that knows quotes and comments
  together. Today it reports a comment inside a text that spans two lines, and an emoji in a comment moves
  the place of later errors by one.
  The limit check must read quotes and comments in the same way, or a `#` comment with a quote in it hides a
  million errors from the limit and validation runs out of memory.
- Files: `src/engine/repair/locateErrors.ts`, `scan.ts`, `limits.ts`, `src/worker/diagnostics.ts`, tests.
- Accept:
  - Each row above, tested through `parseDiagnostics`, with line and column.
  - The user's example reports line 2, column 3, and **Go to error** puts the caret there (browser test).
  - A real line break inside a closed text, `{"a":"x<line break>y"}`, does not claim that a quote is missing.
  - `{"a":1 /*😀*/ "b":2}` reports the missing comma at offset 14, not 13. A `//` inside any text is not a comment.
  - A first line `# "` followed by a list of 1,000,002 zeros without commas is stopped by the limit.
  - Repair eligibility of all 60 cases is unchanged.

### Step 3: say when more errors may follow
- Build: when uncertain errors are hidden, the tray says
  `More errors may appear after you fix this one.` The count stays the number of certain errors. The worker sets
  a flag `hasUncertainErrors` before it cuts the list at 10,000 errors, and the flag travels to the tray. `App.tsx`
  drops the uncertain errors today, and the worker can drop them even earlier.
- Files: `src/worker/diagnostics.ts`, `json.worker.ts`, `src/domain/workerProtocol.ts`, `workspace.ts`,
  `src/state/*`, `src/hooks/useWorkspaceController.ts`, `src/app/App.tsx`, `src/components/errors/StatusTray.tsx`, tests.
- Accept: shown for the user's example, not shown for `{"a":1,}`. Shown when the only uncertain error is number
  10,001. Tested through the whole app. Readable at 320 px width.

## Phase 2: more safe repairs

### Step 4a: less memory in the scan
- Build: `readLexemes` makes one object for every value and character. A 10 MB list of zeros with one error needs
  689 MiB for them (measured). Store them packed instead: two
  `Uint32Array` for start and end, and one `Uint8Array` for the kind and the flags (string, single-quoted,
  malformed). That is about 90 MiB. Ordinary number arrays would need 240 MiB. This problem exists today.
- Files: `src/engine/repair/scan.ts`, `rules.ts`, `locateErrors.ts`, `tests/speed/*`, `doc/performance.md`.
- Accept: the same input needs less than 120 MiB for the scan data, with array buffers counted. No result changes.
  Record the peak memory of the worker at 10 MB for four inputs: many values, many changes, four choices, and
  one long text. Later steps may not pass these peaks by more than 10%. Step 8 adds many assumptions as a fifth.

### Step 4b: a verifier that checks structure and meaning
- Why: today the verifier compares only the list of values. It accepts `[1,]` to `[1,{}]`, `[1,]` to `[[1]]`,
  `{"a":1,}` to `["a",1]`, and moving `"b"` into another container (all four tested). The search does not create these
  repairs, but the verifier would not stop them.
- Build:
  - Every edit names its kind. The verifier has a closed list of kinds, and checks that the text and its
    neighbours fit the kind. For example, "missing comma" only adds `,` between two complete values.
  - Every character of the original is accounted for: unchanged, or part of a checked edit.
  - Existing containers, empty containers and the role of a name or a value never change, except in this closed
    list of structure changes. Each has its own check and its own forged repairs.

    | Input | What may change |
    | --- | --- |
    | `"name" "John"` | two values without structure become one object or one list |
    | `{"a":1 2}` | the last two values become a list for that name, or the object and the last value become a list |
    | `[[1 2]` | a missing closer may stand at any place between two values |
    | step 11 | one outer pair around the whole input |
  - An unchanged value keeps its exact source. A changed value must be on the list of its kind, with the same
    decoded value before and after. The list starts empty, so this step changes no result.
  - The verifier has its own reader for text, comments and structure, in its own file. It does not use
    `tokenizer.ts` or `scan.ts`, so one mistake cannot both create a wrong repair and approve it. It compares
    both texts side by side and keeps only the open containers, never a list of all values.
  - The result says which is true: `exact-source`, `same-meaning`, or `with-assumptions`. It replaces
    `exactSourcePreserved: true`, which would be false for step 5.
- Files: `src/domain/repair.ts`, `src/engine/repair/verifyCandidate.ts`, `fingerprint.ts`, new `sourceReader.ts`,
  `rules.ts`, tests.
- Accept: the four repairs above are rejected. Also rejected: `[1.0]` to `[1]`, `["a"]` to `["\u0061"]`, `[1]` to
  `["1"]`, two swapped values, a name swapped with its value. The three
  existing kinds of choice still work. No outcome of an existing test changes, only the shape of its objects.

### Step 5: other quotes and raw characters in text
- Build:
  - `'...'`: escape an inner `"`, and turn `\'` into `'`. When an inner `"` stands beside `,` `:` `;` `=` `[` `]`
    `{` or `}` (spaces ignored), it stays manual: `['a","b']` may be two texts. The same holds for the marks below.
  - Curly quotes `“...”` and `‘...’`, and backticks. The opening and closing marks must match, and after the
    closing mark comes a space, a structure character or the end. Backtick text with `${` stays manual.
  - A raw tab or other control character inside a closed text becomes its escape. Line breaks wait for step 10.
- Files: `tokenizer.ts`, `scan.ts`, `rules.ts`, `limits.ts`, `sourceReader.ts`, `locateErrors.ts`,
  `src/worker/diagnostics.ts`, tests.
- Accept:
  - `{'a':'it\'s'}`, `{'a':'say "hi"'}`, `{“a”:“b”}`, a backtick pair, and a raw tab are safe.
  - Manual: `['a","b']`, `['a";"b']`, `{'a':'x";"admin"="true'}`, the same with curly
    quotes and backticks, `{'a':'x","admin":"true'}`, a line break inside text, `{“a":1}`, `‘it’s’`, `` `${x}` ``, `"\q"`.
  - Curly quotes and backticks inside normal `"..."` text never change.

### Step 6: separators and closers
- Build: `=` or `=>` becomes `:` only after a property name. `;` becomes `,` only between two complete
  properties or items. An extra comma is removed in objects only. A missing `]` or `}` is added in front of a
  closer of the outer container. Today the scan stops at such a closer before it tries earlier places, so the
  scan must follow every place, also around the new `;` separators, within the limit of four meanings.
  The label of a choice names only what differs from the other choices. All line numbers come from one pass:
  today each closer reads the text from the start again, which becomes very slow with 100,000 closers.
- Files: `tokenizer.ts`, `scan.ts`, `rules.ts`, `limits.ts`, `locateErrors.ts`, `src/worker/diagnostics.ts`,
  tests.
- Accept:
  - Safe: `{"a"=1}`, `{"a"=>1}`, `{"a":1;"b":2}`, `{"a":1,,"b":2}`, `{"a":[1,2}`.
  - Manual: `[1,,2]`, `[,1]`, `{"a":1]`, `[1,2}`, `[1 ,]]`, `{"a":==1}`.
  - `{"a":[[1,2]}` gives two choices, `[[1,2]]` and `[[1],2]`, never "safe". The button is enabled without creating a
    candidate.
  - `{"a":1,` stays manual: one comma at the end of the input means a cut file.
  - 100,000 lists that each miss a `]`, with two meanings at the end, finish within the speed limit, and each
    label stays shorter than 200 characters.
  - `{,}` and `{"a":1 "b":2,,}` keep a clear rule: a comma with no property before it stays manual, and extra commas
    after a property are removed.

### Step 7: names, numbers and characters around the JSON
- Build: quotes for a bare property name: it starts with a letter, `_` or `$`, holds only letters, digits,
  `_`, `$` and `-`, and has its `:` or `=`. Words that can also be a value (`true`, `null`, `True`, `None`,
  `NaN` and the like) stay manual, because the type of the name is unclear. `.5` and `+1` as in R3, compared digit by digit and never as
  floating point. Remove a byte order mark (a hidden character at the start of some files) and one final `;`.
  Turn a non-breaking space outside text into a space, but not between two values or next to a comma:
  `[1<nbsp>234]` may be 1234, and `[1,<nbsp>]` may miss a value. Remove a Markdown code fence only when the first line
  is the opening mark, with or without the word `json`, and the last line is the closing mark.
- Files: as in step 6, plus `sourceReader.ts`.
- Accept:
  - Safe: `{a:1}`, `{name:"John",age:3}`, `[.5,-.5,+1]`, a byte order mark, a non-breaking space, a fence,
    `{"a":1};`.
  - Manual: `{"a":John}` (replaced, see R6), `{1:2}`, `{null:1}`, `{True:1}`, `{a b:1}`, `{"u":http://x}`, `[5.]`, `[01]`, `[+-1]`, `[1 +2]`, `["x" +1]`,
    `[1 .5]`, `[1<nbsp>234]`, `[1,<nbsp>]`.
  - `[+0.10000000000000000001]` keeps every digit.
  - The 60-case table shows 24 safe and 36 manual.

## Phase 3: likely repairs

### Step 8: the likely level, from engine to screen
- Build: `RepairCandidate` gets `assumptions`, a list of named assumptions, empty for a safe repair. The
  analysis gets the kind `likely`, and an error gets the repair state `likely`. The verifier receives the
  assumptions and allows only the changes that they name. The safe search runs first. When it finds nothing, the
  likely search runs. When it finds a repair and the input also fits a likely rule, both run, and different
  meanings become choices (R2).
- Screen:
  - Title `Review likely repair`. Button `Accept likely repair`. `Reject` stays as it is.
  - Above the comparison, a box in the style of the cut-file warning: `Rectifier had to assume something.`,
    then every single assumption with its line, column, full text, and the value before and after, with visible
    marks for spaces at the end. Selecting one shows its place in the comparison. 100 at a time with the page buttons of the
    error list. A count alone is not enough: one important deletion could hide behind 1,000 harmless ones.
  - In the choice dialog, a likely choice carries the same box. No choice is selected in advance.
    Its label says what it means, for example `Read " 2" as text`, never an empty label. The text
    "preserves the same data" appears only when it is true.
  - Error status: `Repair can suggest a fix. Check it carefully.`
  - Not by colour alone. Same behaviour with the keyboard and at 320 px width.
- Files: `src/domain/repair.ts`, `diagnostics.ts`, `workerProtocol.ts`, `src/engine/repair/analyzeJson.ts`,
  `candidates.ts`, `verifyCandidate.ts`, `src/worker/json.worker.ts`, `diagnostics.ts`,
  `src/hooks/useRepairFlow.ts`, `src/app/App.tsx`, `src/components/errors/*`, tests.
- Accept: a likely result can never open the safe dialog. Reject leaves everything as it was. A made-up
  repair with 1,000 assumptions shows all of them, and two equal ones on one line can be told apart. Accept still validates the text before it becomes the result. A candidate with an undeclared assumption is rejected.

### Step 9: Python words and comments
- Build: `True`, `False` and `None` become `true`, `false` and `null`, only as a whole word in the place of a
  value. Turn `//`, `/* */` and `#` comments outside text into a space, so `[1/* x */2]` never becomes `[12]`.
- Files: `scan.ts`, `rules.ts`, `limits.ts`, `locateErrors.ts`, `verifyCandidate.ts`, tests.
- Accept: `"True"` and `"a // b"` as text never change. `{True:1}`, `TRUE` and an unclosed `/*` stay manual.
  `{"a":1 // note, "b":2}` stays manual (R5). `[1/* x */2]` never becomes `[12]`.
  A real document with 1,000 comments shows all of them in the preview.

### Step 10: missing closing quote, and line breaks inside text
- Build:
  - Property name: the text ends with `:` and optional spaces, and a value starts directly after it. The quote
    goes in front of that `:`.
  - End of line: the quote goes after the last visible character, or in front of one final comma. The rest of
    the line holds no quote, bracket, brace or other comma, and more content follows on a later line.
    The comma and any spaces at the end are assumed to be outside the text, and the preview says so for each.
  - Line break inside a closed text: it becomes `\n` (or `\r\n`), as a likely repair (R9).
  - After that the normal scan adds missing commas, so the user's example becomes one repair.
- Files: `tokenizer.ts`, `scan.ts`, `rules.ts`, `limits.ts`, `locateErrors.ts`, `verifyCandidate.ts`, tests.
- Accept:
  - The user's example (case 60) gives one likely repair with the values `John`, `true`, `Dhaka`, `john@example.com`,
    `editor` and `viewer`, and its error list names every missing quote and comma.
  - Manual: `{ "name": "John }`, `{"a":1,"b":"hel`, `{"a":"say "hi" now"}`, `{"a": x"}`, `{name": 1}`.
  - `{"a":"x<line break>y"}` is one likely repair. `["a,<line break>" 2,<line break>3]` gives
    two choices: a text and the number 2, or the texts `a` and ` 2`. (Changed by the final review: manual, see R9.)
  - `{"a: " 1,<line break>"b":2}` gives two choices, not a safe repair. (Changed by the final review: manual,
    see R2.)
  - `["a,<line break>` followed by a million values without commas stops at the limit and does not run out of memory.
  - The decoded text has every original character inside its range, in the same order. A line break counts as
    kept when it became `\n`.

### Step 11: several documents, and missing outer braces
- Build: complete objects or arrays that each start on a new line go into one list. `"a":1,"b":2` gets outer
  braces.
- Files: `scan.ts`, `rules.ts`, `limits.ts`, `locateErrors.ts`, `verifyCandidate.ts`, tests.
- Accept: `{"a":1}` and `{"a":2}` on two lines give a likely list. `1 2`, `{"a":1}{"a":2}` on one line and
  `{"a":1}}` stay manual. `"name" "John"` still gives its two choices.

### Step 12: final proof
- Build: a random test with two groups. Group one: mistakes that can be undone in one way only, and the repair must
  give back the original. Group two: mistakes that can collide, such as `[1,2]` broken into `[12,]`, where the test
  only checks that every changed character belongs to an allowed edit. The comparison keeps duplicate names, order and exact
  digits, so it does not use `JSON.parse`. Extend the speed tests with each new rule at 1, 5 and 10 MB.
- Files: `tests/engine/repairRandom.test.ts`, `tests/speed/*`, `doc/performance.md`,
  `doc/execution-reports/repair-rules/phase-1.md` to `phase-3.md`.
- Accept:
  - 20,000 random cases with a fixed seed pass in both groups. A likely result that differs from the original is
    listed and reviewed by hand.
  - Table: 24 safe, 12 likely, 24 manual.
  - At 10 MB: validation within 5 s, repair analysis within 10 s, the page answers within 250 ms (the limits of
    `doc/performance.md`), and memory within the limit from step 4a. The browser test checks which dialog opens.
  - A separate Claude review tries to find an input whose data a safe repair changes. It finds none.

## Tests that change

| Test | Step | Change |
| --- | --- | --- |
| `tests/engine/repairCoverage.test.ts`: `['a"b']`, `['a\'b']` | 5 | become safe |
| the same file: `["a<tab>b" "c"]` | 5 | becomes safe |
| `tests/engine/repairComparison.test.ts`: `+1` and `.5` in seven contexts | 7 | safe, but manual beside a missing comma |
| the same file: explicit unknown tokens such as a non-breaking space | 7 | as a list item they stay manual |
| `tests/worker/errorsExplained.test.ts`: `{"a":1 "b":2,,}` | 6 | both errors become repairable |
| the same file: `{"a":1 "b":2} // note` | 9 | becomes likely |
| `tests/engine/repairText.test.ts`: four texts with a line break | 10 | become likely, checked in `likelyTexts.test.ts` |
| `tests/engine/repairLimits.test.ts`: a closed text with a line break | 10 | its changes count now; an unknown escape takes its place |
| `tests/worker/namedErrors.test.ts`: the user's example, `{'name: 'John'}`, a missing comma before such a name, `['x,<line break>'y']`, a list with two such lines | 10 | every error is listed, not only the first |
| the same file: the explanation of two texts with a line break | 10 | names only the line break |
| `tests/worker/errorsExplained.test.ts`: more errors may follow in the user's example | 10 | no, all are listed |
| `tests/components/App.drawerTray.test.tsx`, `e2e/schema-tray.spec.ts`: the note about more errors | 10 | another input, `[1} @` |
| `e2e/schema-tray.spec.ts`: the button for the user's example | 10 | enabled |
| `tests/engine/sourceReader.test.ts`: the files of the verifier | 11 | one more file, `outerAssumption.ts` |
| `tests/engine/likelyChecks.test.ts`: the kinds without their own range check | 11 | another title only |
| repair objects in `contracts`, `useRepairFlow`, `RepairFlow` and `workspaceReducer` tests | 4b, 8 | new fields only |
| edit objects in `repair`, `repairComparison` and `RepairDiff` tests | 4b | each edit gets its kind |
| `tests/engine/repair.test.ts`: `exactSourcePreserved: true` | 4b | becomes `exact-source`, just as strict |
| worker, controller and reducer tests with a validation answer | 3 | new flag only |

These stay as they are: `['a","b']`, `{'a':'x","admin":"true'}`, `{,}`, and every other refusal.

## Order

Steps 0, 1, 2, 3, 4a, 4b and so on run one after another. Most of them change the same files.

Each phase is useful alone. Stopping after phase 1 gives better messages. Stopping after phase 2 gives more
safe repairs with no guessing.

## Risks

| Risk | Protection |
| --- | --- |
| A "safe" repair changes data | Separate reader and closed list in the verifier (step 4b), a safety review per step, random test (step 12) |
| Users accept a likely repair without reading it | Different title, button and assumption box (step 8) |
| A new rule changes the result of an old case | The 60-case table fails (step 1) |
| Large files become slow or use too much memory | Smaller scan data (step 4a), limits inside each search, speed tests per rule |

## Not in this plan

Missing opening quotes, quotes inside text, JavaScript code around JSON, and cut files. Each needs a larger
guess. They get clear messages where step 2 covers them.
