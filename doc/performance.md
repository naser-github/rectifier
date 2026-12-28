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

Over the budget: 900,000 `None,` and then `[1,2,3`, which gives choices, took one page
task of 284 ms in Chrome (limit 250 ms).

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
