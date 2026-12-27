# Repair rules, phase 2: more safe repairs

Plan: `docs/features/repair-rules/PLAN.md`. Dates: 2026-12-27 to 2026-12-28.

| Step | Commit | Result |
| --- | --- | --- |
| 4a less memory in the scan | `d53a0d1` | Done |
| 4b stronger verifier | `9cdf49c` | Done |
| 5 other quotes and raw characters | `46387ad` | Done |
| 6 separators and closers | `8aaae19` | Done |
| 7 names, numbers, wrappers | `8cb48bf` | Done |

The 60 cases: 24 safe, 36 manual (6 safe before).

## Agent runs

| Step | Role | Model | Reasoning | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| 4a | builder, with one fix round | Opus 5.6 | high | done | 189765 tokens (last report) |
| 4a | code and repair-safety reviewer | Opus 5.6 | high | FAIL on the memory measurement; fixed | 105756 tokens |
| 4b | builder, with one fix round | Opus 5.6 | high | done | 237645 tokens (last report) |
| 4b | code and repair-safety reviewer | Opus 5.6 | high | FAIL: 1 medium; fixed | 137293 tokens |
| 5 | builder, with one fix round | Opus 5.6 | high | done; stopped once by an access error | 332671 tokens (last report) |
| 5 | code and repair-safety reviewer, two passes | Opus 5.6 | high | FAIL (1 high, 1 low), then PASS | 263183 tokens (last report) |
| 6 | builder, with one fix round | Opus 5.6 | high | done | 351282 tokens (first report) |
| 6 | code and repair-safety reviewer | Opus 5.6 | high | FAIL: 1 high regression; fixed | 246060 tokens |
| 7 | builder, with one fix round | Opus 5.6 | high | done | 327497 tokens (first report) |
| 7 | code and repair-safety reviewer | Opus 5.6 | high | PASS | 231315 tokens |
| 7 | UI reviewer (also steps 5 and 6) | Sonnet 5.6 | medium | PASS, 2 low; fixed | 121345 tokens |

The requirements review of every step was done by the orchestrator.

## Verification after step 7

`lint`, `format:check`, `architecture`, `typecheck` and `build` passed. Unit tests: 2533 passed. Browser
tests: 97 passed. Not run: screen reader, real phone, other browsers than Chrome.

## Open points

- The old search called some inputs safe although they had two meanings, for example `{"x":["a" "b" "c"`.
  Step 6 fixed this.
- Validating a 10 MB list of zeros takes about 6.3 s in Node; the limit is 5 s. Older than this work.
- The schema check can report a false error in Node 26 because of a `JSON.parse` bug with escaped names.
  Chrome 159 is correct.
- JSON with non-breaking spaces as indentation stays manual, as the plan requires.
- `{'b'}` enables Repair JSON although the analysis ends with manual guidance.
- A missing closer before a property, `{"a":[1,"b":2}`, stays manual.
