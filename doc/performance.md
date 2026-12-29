# Rectifier v1 Performance Report

## Reference Machine

- **OS:** Linux
- **Browser:** Chromium (Playwright headless, production build)
- **Date:** 2026-06-26

## Release Performance Budgets

| Budget | Target | Status | Measured |
| --- | --- | --- | --- |
| 10 MB valid JSON validation | ≤ 5 s | Pass | 1,559 ms |
| 10 MB repair analysis | ≤ 10 s | Pass | 2,443 ms |
| UI responsiveness during processing | ≤ 250 ms | Pass | 110 ms |
| Main-thread long task caused by Rectifier | ≤ 500 ms | Pass | 72 ms after upload handoff |

## Measured Results

### Validation Time

| Fixture | Size | Time | Pass/Fail |
| --- | --- | --- | --- |
| 1 MB valid array | ~1,048,576 B | Passed browser assertion | Pass |
| 5 MB valid array | ~5,242,880 B | Passed browser assertion | Pass |
| 10 MB valid array | <= 10,485,760 B | 1,559 ms | Pass |

### Repair Analysis Time

| Fixture | Size | Time | Pass/Fail |
| --- | --- | --- | --- |
| 10 MB supported-invalid | <= 10,485,760 B | 2,443 ms | Pass |

### Responsiveness

| Test | Target | Measured | Status |
| --- | --- | --- | --- |
| UI interactive during worker processing | 250 ms | 110 ms | Pass |

### Memory

| Fixture | Peak JS Heap | Status |
| --- | --- | --- |
| 10 MB valid | 142,758,736 B used JS heap | Recorded |

### Memory of validation and repair analysis at 10 MB

Measured 2026-12-27 with Node 26.11.1 on Linux. "Before" keeps one object for each
value and character. "After" is step 4a of the repair rules, which packs them into
nine bytes each (`src/engine/repair/lexemes.ts`).

The scan data of a 10 MB list of zeros with one error: 753 MiB before, 90 MiB
after. The limit is 120 MiB, with array buffers counted.

Highest memory of a process that validates the input and then analyses the
repair, as the worker does. It includes Node itself and the input. The median of
five runs, with the range:

| Input | Errors | Result | Before | After | Limit |
| --- | --- | --- | --- | --- | --- |
| Many values: 5.2 million zeros | 1 | safe | 1,086 MiB (1,075 to 1,334) | 524 MiB (512 to 525) | 576 MiB |
| Many changes: 1 million missing commas | 1,000,000 | safe | 477 MiB (477 to 478) | 414 MiB (410 to 419) | 455 MiB |
| Four choices: one `]` with four possible places | 1 | ambiguous | 622 MiB (620 to 624) | 575 MiB (557 to 578) | 632 MiB |
| One long text | 1 | safe | 149 MiB (149 to 150) | 149 MiB (149 to 150) | 163 MiB |
| Many assumptions: 1 million comments | 1,000,000 | likely | Not possible | 540 MiB (540 to 541) | 594 MiB |

"Many assumptions" was added on 2026-12-28 with step 9, which repairs comments.

These runs use `--predictable --predictable-gc-schedule`. The first flag removes
the background threads, the second fixes how the heap grows. Without the flags the
garbage collector may wait longer, which is closer to real use, but the value
then also shows when it ran. Ranges of five runs without the flags:

| Input | Before | After |
| --- | --- | --- |
| Many values | 2,120 to 2,712 MiB | 580 to 597 MiB |
| Many changes | 638 to 654 MiB | 538 to 688 MiB |
| Four choices | 1,052 to 1,681 MiB | 669 to 685 MiB |
| One long text | 142 to 143 MiB | 142 to 143 MiB |
| Many assumptions | Not possible | 519 to 547 MiB |

- A later step may not pass the "After" value of the first table by more than 10%.
  That is the limit in the table, and `tests/speed/workerMemory.speed.test.ts`
  checks it.
- With one object for each lexeme, as before, "many values" and "many changes"
  pass their limits and the test fails. "Four choices" would stay just below its
  limit.
- The test runs the inputs side by side, which takes about 20 s. The values of the
  first four were then the same or up to 4% lower: 512, 404 to 406, 553 to 569 and 149 to 150 MiB.
- The limits were measured with Node 26 only. The `Dockerfile` uses Node 22, which
  may need its own values. Chrome was not measured either.
- The time did not change by more than the normal difference between runs.

### Search for the place of a missing closer at 10 MB

Measured 2026-12-27 with Node 26.11.1, one run each. The input is a number of open
lists, then five million zeros and one missing comma. Every comma is one more place
for each closer, so the result is manual. "Before" is step 5 of the repair rules.

| Open lists | Before | After | Budget |
| --- | --- | --- | --- |
| 4 | 18,255 ms | 3,793 ms | ≤ 10 s |
| 31 | Not measured | 4,636 ms | ≤ 10 s |

The search used to add every place to a list that already had too many. It now
skips them, and stops after 20 million steps with several open readings
(`src/engine/repair/meanings.ts`).

The slowest known input for this search has as many missing closers as the limit allows and four
choices: `[`, then 999,990 times `{"a":[1},`, then `{"a":[[1,2,3,4]}]` (9 MB).
Measured 2026-12-28, three runs:

| Step | Time | Highest memory | Budget |
| --- | --- | --- | --- |
| Validation with eligibility | 4,680 to 5,134 ms | 313 to 318 MiB | ≤ 5 s |
| Repair analysis | 8,033 to 9,057 ms | 885 to 1,254 MiB | ≤ 10 s |

With the flags of the memory table above, the highest memory is 686 MiB. One of
the three validation runs was over its budget. The analysis is close to its budget, so
no test checks this input: a busy machine would fail it.

### A repair with a million assumptions at 10 MB

Measured 2026-12-28 with Node 26.11.1 and installed Chrome (headless, production
build). The input is `[`, then a million times `1234/*x*/,`, then `1]`. "Words" has
`None,` and spaces in place of the comments. "Safe" is a million missing commas.

| Step | Comments | Words | Budget |
| --- | --- | --- | --- |
| Validation with eligibility (Node, three runs) | 2,345 to 2,398 ms | 2,345 to 2,589 ms | ≤ 5 s |
| Repair analysis (Node, three runs) | 1,642 to 1,880 ms | 1,799 to 1,910 ms | ≤ 10 s |

The worker used to post one object for each edit and assumption. The page stood
still while the browser copied them. It now gets lists of numbers that move without a
copy, and makes the objects itself (`src/lib/packedResponse.ts`). In Chrome, from the
click on Repair JSON until the dialog is open, one run before and four runs after:

| Input | Message before | Message after | Longest task before | Longest task after | Budget |
| --- | --- | --- | --- | --- | --- |
| Comments | 137 MB | 34 MB | 758 ms | 150 to 179 ms | ≤ 250 ms |
| Words | 148 MB | 38 MB | Not measured | 173 to 205 ms | ≤ 250 ms |
| Safe | 87 MB | 27 MB | 488 ms | 88 to 100 ms | ≤ 250 ms |

The message holds the repaired text of 7 to 10 MB as well. Going to the last page of
the assumptions took one task of 123 to 145 ms. `e2e/performance.spec.ts` checks the
input with comments. While other tests loaded the machine it measured 217 ms.

Over the budget at that time: 900,000 `None,` and then `[1,2,3`, which gives choices,
took one page task of 284 ms in Chrome (limit 250 ms). Step 12 fixed this, see below.

### Missing quotes and line breaks at 10 MB

Measured 2026-12-28 with step 10 of the repair rules, load average 2 to 3. The
worker times are one run in Node 26, without the browser. The longest task is from
the click on Repair JSON until the dialog is open, in installed Chrome (headless,
production build).

| Input | Size | Outcome | Validation | Analysis | Longest task |
| --- | --- | --- | --- | --- | --- |
| 990,000 texts without a closing quote | 8.5 MB | likely | 3,411 ms | 2,948 ms | 206 ms |
| 870,000 names without a closing quote | 10.0 MB | likely | 2,994 ms | 2,768 ms | 100 ms |
| 999,000 line breaks in one text | 8.6 MB | likely | 1,390 ms | 1,943 ms | 166 to 264 ms |
| 999,000 texts with a line break | 8.6 MB | likely | 3,403 ms | 3,456 ms | 163 ms |
| One missing quote in front of 480,000 properties | 10.3 MB | likely | 2,349 ms | 2,038 ms | Not measured |
| `["a,<line break>" 2` and 5 million zeros | 9.5 MB | ambiguous | **4,932 to 6,363 ms** | 4,641 to 5,257 ms | Not measured |
| `["a,<line break>` and 5 million zeros without commas | 9.5 MB | manual | 640 ms | 719 ms | No dialog |

- The analysis stays within its budget of 10 s.
- One text with 999,000 line breaks passed the page budget of 250 ms in two of four
  runs (264 ms).
- **Over budget:** validation of the input with two readings took 4.9 to 6.4 s in five
  runs (limit 5 s, 3.4 to 3.5 s before step 10). Each reading has to be read once for
  the button, and the first one again for the error list. The search for readings runs
  once for both; when it ran twice, the same input took 8.2 s.
- **Over budget:** a text with a colon in it and two readings, in a list that lacks its
  closing bracket, in front of 5 million zeros. Validation took 8.8 to 9.3 s and the
  analysis 5.4 to 6.6 s in five runs, on a machine that was slower at that time: the
  same input without the colon took 7.0 to 7.9 s. The button also has to know whether
  the list may have ended behind that text.
- The longest tasks were measured before that change, which only touches the worker and
  one line of text on the page.
- With the flags of the memory test the highest memory was 548 MiB for one likely
  repair (999,000 texts with a line break). A choice with 900,000 texts without a
  closing quote took 691 MiB.

### Several documents and missing outer braces at 10 MB

Measured 2026-12-28 with step 11 of the repair rules, in the same way as above. The
worker times are one or two runs each, and seven of the last input, on a machine with a
load average of 3 to 10. The longest tasks are two runs at 4 to 5.

| Input | Size | Outcome | Validation | Analysis | Longest task |
| --- | --- | --- | --- | --- | --- |
| 999,000 documents, one on each line | 9.5 MB | likely | 1,346 to 1,966 ms | 2,504 to 3,531 ms | 155 to 213 ms |
| 300,000 documents with two properties each | 8.9 MB | likely | 1,076 ms | 1,837 ms | Not measured |
| 499,000 documents with a `None` in each | 3.3 MB | likely | 1,517 ms | 1,955 ms | 169 to 178 ms |
| 700,000 properties without braces and commas | 9.9 MB | likely | 3,182 to 4,572 ms | 4,298 to 6,708 ms | 97 to 134 ms |
| A list of 5.2 million zeros, then a small one | 9.9 MB | likely | 1,603 to 2,186 ms | 3,877 to 5,094 ms | 63 to 85 ms |
| One property with 5.2 million zeros | 9.9 MB | likely | 1,350 ms | 3,520 ms | Not measured |
| `"x":0,<line break>"a: " 1,` and 5 million zeros | 9.5 MB | ambiguous | **6,181 to 11,112 ms** | **8,661 to 13,518 ms** | Not measured |

- **Over budget:** the last input, which has two readings and lacks its braces as well.
  Every run missed the validation limit of 5 s, and most runs missed the analysis limit
  of 10 s. An input with two readings was over the limit of 5 s before (see above).

Step 12 brought this input and the ones above that were over budget within it.

### All repair rules at 1, 5 and 10 MB

Measured 2026-12-29 with step 12 of the repair rules. `tests/speed/repairRules.speed.test.ts`
builds the code of the worker, starts one Node process for each input, and checks all
of them against the limits: 5 s for the validation and 10 s for the analysis. One run
in the full test run, load average 2 to 4. Every item of an input has the mistake where
that is possible. The inputs are in `tests/fixtures/ruleInputs.ts`.

| Input | Outcome | Validation 1 / 5 / 10 MB | Analysis 1 / 5 / 10 MB |
| --- | --- | --- | --- |
| Missing commas | safe | 591 / 2,048 / 4,112 ms | 424 / 1,951 / 3,102 ms |
| Missing colons | safe | 453 / 1,766 / 4,249 ms | 420 / 1,735 / 2,722 ms |
| Extra commas | safe | 464 / 1,570 / 3,642 ms | 403 / 1,621 / 2,657 ms |
| Trailing commas | safe | 445 / 1,802 / 3,748 ms | 393 / 1,409 / 2,429 ms |
| Equals signs | safe | 423 / 1,528 / 3,387 ms | 389 / 1,323 / 2,448 ms |
| Semicolons as commas | safe | 507 / 1,576 / 3,913 ms | 447 / 1,535 / 3,136 ms |
| A final semicolon | safe | 183 / 757 / 1,374 ms | 239 / 1,174 / 1,561 ms |
| Inner closers | safe | 452 / 1,668 / 3,604 ms | 408 / 2,002 / 3,640 ms |
| Names without quotes | safe | 423 / 1,383 / 3,031 ms | 292 / 1,241 / 2,485 ms |
| Other numbers | safe | 288 / 914 / 2,108 ms | 322 / 1,143 / 2,134 ms |
| A byte order mark | safe | 170 / 728 / 1,345 ms | 200 / 995 / 1,608 ms |
| A code fence | safe | 246 / 953 / 1,596 ms | 272 / 1,312 / 2,007 ms |
| Non-breaking spaces | safe | 388 / 1,530 / 2,901 ms | 343 / 1,479 / 2,554 ms |
| Raw tabs | safe | 230 / 597 / 1,705 ms | 196 / 828 / 1,360 ms |
| Escaped single quotes | safe | 183 / 490 / 1,322 ms | 260 / 811 / 1,716 ms |
| Single quotes | safe | 273 / 848 / 1,544 ms | 298 / 1,170 / 1,760 ms |
| Curly quotes | safe | 289 / 885 / 2,184 ms | 295 / 1,055 / 2,287 ms |
| Quotes inside texts | safe | 220 / 615 / 1,688 ms | 323 / 1,031 / 1,888 ms |
| Python words | likely | 371 / 1,016 / 2,393 ms | 235 / 1,074 / 1,632 ms |
| Comments | likely | 347 / 1,112 / 2,356 ms | 275 / 1,097 / 1,481 ms |
| Texts without an end | likely | 262 / 944 / 1,749 ms | 391 / 1,375 / 2,299 ms |
| Names without an end | likely | 292 / 751 / 2,014 ms | 338 / 1,308 / 2,275 ms |
| Line breaks in texts | likely | 285 / 1,025 / 2,052 ms | 365 / 1,659 / 2,680 ms |
| Several documents | likely | 160 / 602 / 1,438 ms | 299 / 1,619 / 2,253 ms |
| Missing outer braces | likely | 162 / 656 / 937 ms | 260 / 995 / 1,761 ms |
| Valid zeros | valid | 11 / 73 / 151 ms | 3 / 19 / 76 ms |
| Zeros and one comment | likely | 180 / 747 / 1,919 ms | 256 / 1,227 / 1,586 ms |
| A choice and zeros | ambiguous | 222 / 1,189 / 2,084 ms | 381 / 1,885 / 3,455 ms |
| A choice, a colon and zeros without an end | manual | 322 / 1,042 / 2,304 ms | 499 / 1,986 / 3,671 ms |
| A choice and zeros without braces | ambiguous | 247 / 1,172 / 2,220 ms | 577 / 2,591 / 5,176 ms |

The three rows with a choice were measured with a comma or colon at the end of the first
text. Such an input is manual since the fix of the final review, so the test now uses the
same inputs without that character. Their times were not measured again on a cool machine.

What the speed work of step 12 changed. It changed no answer of the engine: 600,000 random
inputs gave exactly the same tokens, errors, eligibility and repairs before and after it.
The fix of the final review came later and does change answers: some are manual now (PRD
8.3).

- Strict JSON is recognised with `JSON.parse` before anything else reads it.
- Plain values go straight into the packed list, without a token object for each
  (`src/engine/repair/plainLexemes.ts`).
- The search and the rules pass over a row of plain values at once.
- The verifier compares two pieces of text without making copies of them.
- A text with `\'` in it no longer costs an exception, which took 3 s for 300,000 texts.

The inputs that were over budget, old and new code in turns on the same machine, two or
three runs each:

| Input | Size | Validation before | Validation after | Analysis before | Analysis after |
| --- | --- | --- | --- | --- | --- |
| A valid list of zeros | 10.0 MB | 1,134 to 1,178 ms | 108 to 180 ms | No analysis | No analysis |
| A list of zeros with one comma too many | 10.0 MB | 6,525 to 6,666 ms | 1,200 to 1,305 ms | 3,528 to 3,534 ms | 1,388 to 1,420 ms |
| A list of zeros with one comment | 10.0 MB | 6,336 to 6,893 ms | 1,527 to 1,813 ms | 4,855 to 5,319 ms | 2,085 to 2,299 ms |
| `["a,<line break>" 2` and 5 million zeros | 9.5 MB | 6,414 to 6,552 ms | 1,673 to 2,036 ms | 6,022 to 6,249 ms | 3,112 to 3,404 ms |
| Two readings, missing braces and 5 million zeros | 9.5 MB | 6,362 to 6,663 ms | 1,700 to 2,161 ms | 8,997 to 9,152 ms | 4,644 to 5,141 ms |
| Two such texts, so four readings, and 5 million zeros | 9.5 MB | 11,404 to 11,651 ms | 3,398 to 3,685 ms | 12,741 to 13,898 ms | 6,373 to 6,750 ms |
| 999,990 missing closers and four choices | 8.6 MB | 6,365 ms (one run) | 3,498 to 4,062 ms | 9,223 ms (one run) | 7,791 to 8,815 ms |

**Close to the budget:** the last two inputs. The reference machine is a laptop that slows
down when it is warm or busy, up to twice. In that state the analysis of 999,990 missing
closers took 8.9 to 13.5 s and that of four readings 10.0 to 11.4 s, which is over the
limit of 10 s. No test checks these two: a busy machine would fail them.

**`npm test` is not reliably green on this laptop.** Several tests in
`tests/speed/repairEngine.speed.test.ts` have a limit of 10 s and take longer when the laptop
is warm. The final reviewer of the repair rules ran that file three times on 2026-12-29: 9
of its 31 tests failed in one run (10.1 to 15.3 s), 5 in a run of all tests (10.0 to 12.9
s), and none in the third. They are inputs with almost a million changes, documents or
properties, and lists that lack their closers. The limits did not change. Run the file alone
on a cool machine before you call it a failure.

`tests/speed/repairRules.speed.test.ts` has the same problem. With the final code on
2026-12-29 it failed for 10 and 14 of its 30 tests in two runs of all tests, and for 14 when
it ran alone: 10 MB took 5.0 to 7.8 s for the validation (limit 5 s). The laptop was then
about two times slower than for the table above. The code from before the fix was as slow in
the same minutes, so the fix is not the cause as far as measured. The table was not measured
again.

The highest memory went down as well. With the flags of the memory test: 309 MiB for
many values (limit 576), 352 MiB for many changes (455), 408 MiB for four choices (632),
474 MiB for many assumptions (594) and 134 MiB for one long text (163). The limits did
not change.

**The page.** It now makes the objects of a large repair in steps of 200,000, so that it
can answer between them, and it no longer sorts or walks through all edits to show the
first ones. In installed Chrome (headless, production build), from the click on Repair
JSON until the dialog is open:

| Input | Longest task before | Longest task after | Budget |
| --- | --- | --- | --- |
| 900,000 `None,` and then `[1,2,3`, eight runs | 303 to 413 ms | 105 to 117 ms | ≤ 250 ms |
| 999,000 line breaks in one text, eight runs | 247 to 306 ms | 94 to 233 ms | ≤ 250 ms |
| 990,000 texts without a closing quote, seven runs | 234 to 279 ms | 66 to 133 ms | ≤ 250 ms |

"Before" is three runs on the same day. `e2e/performance.spec.ts` checks the first two
and a million comments. The second one keeps only a small margin.

Opening a file with a million lines takes one page task of about 400 ms, in which the
editor lays out its lines. This is older than the repair rules and within the limit of
500 ms for a long task.

### Beautify of 10 MB

Fixture: compact array of small objects (`generateSmallObjectArray`), input
10,485,723 B, output 17,178,460 B. Measured 2026-12-24 on a loaded machine
(load average 38 to 60).

| Measure | Budget | Measured | Where |
| --- | --- | --- | --- |
| Worker finishes Beautify | ≤ 5 s | 2,130 ms (Node, test run alone) | `tests/speed/format.speed.test.ts` |
| Click Beautify until the editor shows it | Recorded only | 1,532 ms (Chrome) | `e2e/performance.spec.ts` |

The Node time exceeded 5 s when this test ran beside the rest of the unit suite.
Speed tests are therefore in `tests/speed/`. `npm test -- --run` runs them after
the other tests, one file at a time. The limits did not change.

### Editing large input

The input editor holds the full document up to 10 MB. Measured 2026-12-24 in
installed Chrome (headless, production build) on a shared machine, load average
5 to 11. Time is from the key press to the end of the next frame.

| 10 MB file (9.4 to 10 MB) | Near the start | Near the end | Between validation answers | Longest task | Budget |
| --- | --- | --- | --- | --- | --- |
| One line (minified), two runs | 124 to 154 ms | 74 to 90 ms | 89 to 121 ms | 119 to 149 ms | ≤ 250 ms |
| Pretty-printed, two runs | 59 to 77 ms | 44 to 68 ms | 33 to 59 ms | 56 to 72 ms | ≤ 250 ms |

One earlier run of the one-line file missed the budget (402 ms near the start,
549 ms between validations, longest task 533 ms) while other test runs loaded the
machine. Most of the main-thread time per key in a one-line file is CodeMirror
comparing the changed line with the screen, which grows with the line length.

A third run after the last change: one line 94 to 132 ms, pretty-printed 33 to
59 ms, longest task 129 ms. In the same run the longest main-thread task after a
10 MB upload was 165 ms (budget ≤ 500 ms) and 10 MB validation took 2,312 ms.

The input editor inserts the document after it is created. A CodeMirror view
created with a very long wrapped line first lays out the whole line, which took
3.5 to 4.2 s for a 10 MB one-line file.

### Showing a large result

Click to result on screen, installed Chrome (headless, production build), 10 MB
input, measured 2026-12-24, load average 7 to 9, two runs.

| Result | Longest task | Shown after | Budget |
| --- | --- | --- | --- |
| Minify, one line | 101 to 102 ms | 343 to 826 ms | task ≤ 500 ms |
| Beautify, pretty-printed (17 MB) | 294 to 307 ms | 1,112 to 1,915 ms | task ≤ 500 ms |

The result editor also inserts its document after it is created. Before that
change the one-line Minify result blocked the page for 4,799 ms.

### Highlighting cut-off

Highlighting and folding are off for documents longer than 1,048,576 characters.
Measured with highlighting forced on: caret moved to the end, then six keys.

| Size | Shape | End coloured after 3 s | Worst key | Total long-task time | Used heap |
| --- | --- | --- | --- | --- | --- |
| 1 MB | one line | yes | 41 ms | 0 ms | 8 MB |
| 2 MB | one line | yes | 71 ms | 121 ms | 11 MB |
| 4 MB | one line | yes | 66 ms | 775 ms | 16 MB |
| 9 MB | one line | no | 193 ms | 3,140 ms | 46 MB |
| 1 MB | pretty | yes | 29 ms | 410 ms | 11 MB |
| 2 MB | pretty | yes | 20 ms | 802 ms | 17 MB |
| 4 MB | pretty | yes | 29 ms | 1,507 ms | 27 MB |
| 9 MB | pretty | no | 98 ms | 2,615 ms | 65 MB |

## How to Run

```bash
# Speed tests only
npm test -- --run --project speed

# Only the memory of the worker at 10 MB
npm test -- --run --project speed tests/speed/workerMemory.speed.test.ts

# Production build
npm run build

# Start preview server and run performance tests
npx playwright test e2e/performance.spec.ts
```

Measured times are printed by the Playwright reporter.

## Known Limitations

- Playwright headless may differ from headed browser performance.
- 1 MB, 5 MB, and 10 MB valid validation complete on this machine.
- 10 MB supported-invalid repair analysis passes the browser budget assertion.
- Memory measurement is advisory; exact heap values depend on GC timing.
- Worker processing time depends on CPU speed and available memory.
- Main-thread long-task measurement starts after browser upload handoff, so the
  number reflects Rectifier processing rather than Playwright file injection.
