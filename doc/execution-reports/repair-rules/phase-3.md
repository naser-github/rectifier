# Repair rules, phase 3: likely repairs

Plan: `docs/features/repair-rules/PLAN.md`. Dates: 2026-12-28 to 2026-12-29.

| Step | Commit | Result |
| --- | --- | --- |
| 8 the likely level, from engine to screen | `d485c64` | Done |
| 9 Python words and comments | `36400d6` | Done |
| 10 missing closing quote, line breaks in text | `cb66ddd` | Done |
| 11 several documents, missing outer braces | `c356859` | Done |
| 12 final proof | this commit | Done, with one fix from the final review |

The 60 cases: 24 safe, 12 likely, 24 manual.

## Agent runs

| Step | Role | Model | Reasoning | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| 8 | builder, with one fix round | Opus 5.6 | high | done | 349827 tokens (first report) |
| 8 | code and repair-safety reviewer | Opus 5.6 | high | FAIL: 2 medium, 3 low, 1 missing; fixed | 196626 tokens |
| 8 | UI reviewer | Sonnet 5.6 | medium | FAIL: 3 medium, 3 low; fixed | 119020 tokens |
| 9 | builder, with one fix round | Opus 5.6 | high | done; stopped once by the usage limit | 352541 tokens (first report) |
| 9 | repair-safety and UI reviewer | Opus 5.6 | high | FAIL: 1 medium, 1 low; fixed | 224228 tokens |
| 10 | builder, with two fix rounds | Opus 5.6 | high | done | 351463 tokens (last full report) |
| 10 | code, repair-safety and UI reviewer, three passes | Opus 5.6 | high | FAIL, FAIL, then PASS | 284906 tokens (second report) |
| 11 | builder, with one fix round | Opus 5.6 | high | done | 311965 tokens (first report) |
| 11 | code, repair-safety and UI reviewer | Opus 5.6 | high | FAIL: 1 medium, 2 low; fixed | 237298 tokens |
| 12 | builder, with one fix round | Opus 5.6 | high | done | 342372 tokens (report of the fix round) |
| 12 | final repair-safety reviewer, two passes | Opus 5.6 | high | FAIL: 1 finding; fixed; then PASS | 324340 tokens (last report) |

The requirements review of every step was done by the orchestrator.

## The finding of the final review

It is older than step 12. A separator or closer that was typed just inside the quotes gave
a safe repair with the wrong data: `{"age:" 30}` became `{"age:": 30}`. Now the input is
manual when a repair would add a comma, colon, bracket or brace beside a text that has the
same one at that edge (PRD 8.3). The search, the button and the error list follow the same
rule, and the verifier checks it on its own (`src/engine/repair/edgeChecks.ts`).

- The rule also takes away two choices that the plan and the PRD had as examples:
  `{"a: " 1,<line break>"b":2}` and `["a,<line break>" 2,<line break>3]` are manual now.
  The PRD has other examples. Tests that used such inputs have new ones.
- The 60 cases stay 24 safe, 12 likely, 24 manual.
- 800,000 random inputs with the engine before and after the fix, half of them with many such
  texts: a result only ever changed to manual, and each time an old repair had added such a
  character beside such a text.

## Random tests of step 12

`tests/engine/repairRandom.test.ts`, with fixed seeds. It compares names that come back,
the order and every digit, with a reader of its own.

- **Mistakes that can be undone in one way**, 20,000 documents with one to six kinds of
  mistakes: every one got a repair with the expected level, safe or likely, and the
  data of the original. The only exceptions are 23 whose missing closer may stand in a text;
  they are for manual editing.
- The only likely results that differ from the original are texts without a closing quote
  that ended in spaces: `[" spaces <line break>]` becomes `[" spaces"]`. PRD 8.5 says so
  and the assumption names it. The test lists them, and fails for any other difference.
  All 33 of them were read by hand.
- **Mistakes that can collide**, 20,000 documents with one to three characters moved,
  removed, added or replaced: 1,040 safe repairs, 551 likely ones, 74 choices, and
  18,335 for manual editing. In every
  repair each changed character belongs to an edit that its rule allows.
- **One slip**, 20,000 documents in which one comma, colon, closer or quote is lost, doubled
  or one place off: every safe repair (2,940) has the data of the original. With the
  engine before the fix about 1,280 of 4,225 were wrong. Slips that leave no trace of the original
  are left out, for example a second opener.
- Eight more seeds for each group gave the same result (for the first two groups before the
  fix of the final review). They are not part of the suite.

Some combinations are left out of the first group because the engine asks for manual
editing: PRD 8.5 names them, or the input has a second reading. Examples are a comma and a line
break in a text that are both wrong, or `//` in a text beside one without its end.

## Verification after step 12

These are the results of the final code, after the fix of the final review, on 2026-12-29.

`lint`, `format:check`, `architecture`, `typecheck`, `build` and `docker compose config` passed.

**The speed tests did not pass.** Every failure below is a time limit; no test gave a wrong answer.

| Run | Passed | Failed | What failed |
| --- | --- | --- | --- |
| All tests, first run | 3,653 | 11 | 10 in `repairRules.speed.test.ts`, 1 name of astral letters in `repairForms.test.ts` (30.3 s, limit 30 s) |
| All tests, second run | 3,647 | 17 | 14 in `repairRules.speed.test.ts`, 3 in the other speed file |
| `repairRules.speed.test.ts` alone | 16 | 14 | validation of 10 MB 5.0 to 7.8 s (limit 5 s), two analyses 11.8 and 12.4 s (limit 10 s) |
| `repairEngine.speed.test.ts` alone | 27 | 4 | limit of 10 s |
| All browser tests, two runs | 121 | 3 | large Beautify, a million comments, a choice with 900,000 words |
| `e2e/performance.spec.ts` alone | 20 | 0 | |

The laptop was about two times slower than when the table in `doc/performance.md` was measured, also when the
speed files ran alone after a pause. The new rule is not the cause as far as measured: the code from before step
12, the code from before the fix and the final code ran in turns on the same 10 MB inputs. For missing commas the
validation took 10.4 to 11.9 s, 8.0 to 8.1 s and 7.0 to 7.5 s; for comments 4.1 to 6.7 s, 3.2 to 3.6 s and 3.7
to 3.9 s. A green run of the speed tests on a cool laptop with the final code is still missing.

The orchestrator ran the checks once more before the commit, with a quiet machine:

- Unit tests: 3,594 passed. `lint`, `format:check`, `architecture`, `typecheck` and `build` passed.
- Speed tests: 50 passed, 20 failed, all on time limits. `repairEngine.speed.test.ts` alone had 6 failures
  against 11 on the commit before step 12, run one after the other.
- Browser tests: 120 passed, 4 failed, all speed limits. `e2e/performance.spec.ts` alone: 17 passed, 3 failed
  (page tasks of 659 and 406 ms, limits 500 and 250 ms; one analysis of 17.9 s, limit 10 s). The commit before
  step 12 failed the first two the same way (610 and 545 ms). The third test is new in step 12.

Not run: screen reader, real phone, other browsers than Chrome.

## Open points

- **`npm test` is not reliably green.** Several tests in
  `tests/speed/repairEngine.speed.test.ts` take more than their limit of 10 s when the laptop
  is warm: the final reviewer saw 9 of 31 fail in one run (10.1 to 15.3 s), 5 in a run of
  all tests, and none in a third run. They are the inputs with almost a million changes. The
  tests in `tests/speed/repairRules.speed.test.ts` fail in the same way, also alone: 14 of 30
  in the last run. The limits did not change.
- One slip can still give a safe repair with other data when an opener leaves its text:
  `"[1] a"` typed as `["1] a"` becomes `["1] a"]`. The edge of that text has another
  character, so the new rule does not see it. It stays safe.
- The new rule compares only the same character. An `=`, `=>` or `;` inside the quotes is not
  covered: `{"age=" 30}` stays a safe repair with the name `age=`.
- A cut file whose last text ends in the closer that is missing is manual now, for example
  `[{"level":"[INFO]"`. Before the fix it had a safe repair with the warning about a cut file.
- About 2 million short texts and then `[1,2,3` (10 MB) take 4.4 to 7.3 s for the validation
  (limit 5 s) and 8.4 to 12.9 s for the analysis (limit 10 s), measured in the second review.
- Two inputs of 9 MB are within the limit of 10 s for the analysis, but over it when the
  laptop is slow: 999,990 missing closers with four choices (7.8 to 8.8 s, up to 13.5 s),
  and two texts that can each be read in two ways in front of 5 million zeros (6.4 to
  6.8 s, up to 11.4 s). See `doc/performance.md`.
- One text with 999,000 line breaks takes a page task of up to 233 ms; the limit is 250 ms.
- The speed test for every rule makes `npm test` about four minutes longer.
- Solved from phase 2: 10 MB of zeros with one mistake was over the limit of 5 s and now
  takes 1.2 to 1.8 s.
- Solved from phase 1: the explanation of a single-quoted text with `"` inside (step 5).
- The other open points of phases 1 and 2 are unchanged.
