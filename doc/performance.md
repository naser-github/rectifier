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
