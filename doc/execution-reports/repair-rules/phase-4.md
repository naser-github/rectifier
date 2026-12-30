# Repair rules, phase 4: a plain word as a property value

Plan: `docs/features/repair-likely-2/PLAN.md`. Dates: 2026-12-29 to 2026-12-30.

| Step | Commit | Result |
| --- | --- | --- |
| Plan | `57d34ee` | Done |
| 1 documents | `0896119` | Done |
| 2 repair A, a colon or comma typed inside the quotes | none | Dropped by the user after three failed safety reviews |
| 3 repair B, a plain word as a property value | `41a33da` | Done |
| 4 final checks | this commit | Done, but see "Not run" |

`{"a": John}` now has a likely repair to `{"a": "John"}`. `{"age:" 30}` stays manual. The code of step 2 is
parked on the branch `wip/repair-inside-quotes`, commit `1edfcdc`, and is not for merging. The user had the
branch deleted after the work was merged to `main`.

The 60 cases: 24 safe, 13 likely, 23 manual.

## Agent runs

| Step | Role | Model | Reasoning | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| Plan | plan reviewer | Codex, gpt-6.3-astra | high | done | 138,108 tokens |
| 1 | builder | Codex, gpt-6.1-terra | medium | done | 26,982 tokens |
| 2 | builder | Codex, gpt-6.1-terra | high | done | 135,898 tokens |
| 2 | safety reviewer, first pass | Codex, gpt-6.3-astra | high | FAIL | 133,626 tokens |
| 2 | fix round | Qwen, chosen by the runner | Unavailable | stopped after 1,800 s, changed nothing | Unavailable |
| 2 | fix round | Codex, gpt-6.2-sol | high | done | 113,116 tokens |
| 2 | safety reviewer, second pass | Codex, gpt-6.3-astra | high | FAIL | 116,961 tokens |
| 2 | fix round | Codex, gpt-6.2-sol | high | done | 212,426 tokens |
| 2 | safety reviewer, third pass | Codex, gpt-6.3-astra | high | FAIL; step dropped | 132,966 tokens |
| 3 | builder | Codex, gpt-6.2-sol | high | cut off by the usage limit | 200,348 tokens |
| 3 | builder, went on from there | Claude Opus | high | done | 173,799 tokens |
| 3 | reviewer | Claude Opus | high | PASS | 153,905 tokens |
| 4 | tests, checks and this report | Claude Opus 5.6 | Unavailable | done | Unavailable |

The Codex numbers are the "tokens used" lines of its logs. The Claude numbers of step 3, and that the
stopped run was Qwen and changed nothing, come from the orchestrator.

## Random tests of step 4

`tests/engine/repairRandom.test.ts`, with fixed seeds and 20,000 documents for each group. The list of refused
words is written a second time in the test, and shares no code with the engine.

- **Accepted words.** One or more property values become words: names, words two or three slips away from a
  literal, and letters in any order, in any capitals, with spaces or line breaks behind them. Every one gave a
  likely repair that quotes the words and changes nothing else, with one assumption for each word at its place.
- **Refused words.** One of the words is `true`, `null`, `nan` and so on in other capitals, two of these joined,
  or one slip away from `true`, `false` or `null`. Every one stayed manual, with the button off.
- **Beside another mistake.** One more mistake of 24 kinds: all the safe and likely ones of phase 3, a word in a
  list, and a name that comes back. Every one stayed manual, with the button off.

The engine passed at the first run. To see that the tests can fail, six conditions of the search were broken in
a copy, one at a time: swapped letters, joined words, names that come back, words in lists, capitals, and the
place of the word. The tests failed for all six. Eight more seeds for each group passed too; they are not part
of the suite.

## Verification

On 2026-12-30, with the code of `41a33da` and the new tests.

| Command | Result |
| --- | --- |
| `npm run lint`, `format:check`, `architecture`, `typecheck`, `build` | passed |
| `docker compose config` | passed |
| `npm test -- --run --maxWorkers=2` | 3,973 passed, 0 failed, speed tests included |
| all browser tests, on port 4179 with the installed Chrome | 128 passed, 0 failed |

## Speed

No speed test failed in the run of all tests. `repairRules.speed.test.ts` and `repairEngine.speed.test.ts` then
ran alone four times, in turns with the commit before step 3. No run was green, and the failing inputs were
different each time. Every failure is a time limit.

| Run | Commit | Passed | Failed | What failed |
| --- | --- | --- | --- | --- |
| 1 | `0896119` | 60 | 1 | 31 open lists (11.3 s, limit 10 s) |
| 2 | `41a33da` | 62 | 1 | missing colons, validation 5.6 s (limit 5 s) |
| 3 | `41a33da` | 62 | 1 | trailing commas, validation 5.4 s |
| 4 | `0896119` | 58 | 3 | inner closers 5.9 s, names without quotes 5.4 s, non-breaking spaces 7.9 s, all validation |

The five inputs of `repairRules.speed.test.ts` that failed once ran four more times on each commit, in turns.
Median at 10 MB, validation / analysis:

| Input | `0896119` | `41a33da` |
| --- | --- | --- |
| missing colons | 4.5 / 3.8 s | 4.4 / 3.8 s |
| trailing commas | 4.1 / 3.4 s | 4.1 / 3.7 s |
| inner closers | 4.6 / 5.1 s | 4.3 / 4.9 s |
| names without quotes | 4.1 / 3.6 s | 5.7 / 4.7 s |
| non-breaking spaces | 5.3 / 5.3 s | 5.3 / 4.2 s |

Names without quotes looked slower, so it was measured again:

- Four more rounds: validation 3.7 to 4.1 s before step 3 and 4.2 to 6.5 s after it.
- Three rounds on a quieter machine, with the processor time of the whole script: 11.9 to 12.3 s before and
  11.5 to 12.4 s after, and validation 3.6 to 3.8 s and 3.6 to 3.9 s.
- The new scan alone takes 9 to 14 ms for 10 MB of each of these inputs.

So step 3 does not need more processor time there as far as measured, and the longer times look like the load of
the laptop, which other programs used too. The two new inputs are far below the limits: one word near the end
takes 0.5 to 0.6 s for the validation and 0.6 s for the analysis, and many words 0.5 s and 1.0 to 1.1 s.

## Not run

- The plan asks in step 4 for a separate review that tries to break repair B. The review of step 3 passed, but
  step 4 had no reviewer of its own.
- Screen reader, real phone, other browsers than Chrome.

## Open points

- **A literal that was cut short is offered as text.** `fal`, `tr`, `nu`, and also `undefind`, are more than one
  letter away from `true`, `false` and `null`, so `{"a":fal}` becomes `{"a":"fal"}`. The plan allows it, it is
  likely and never safe, and the preview names the word.
- **Some real words are refused**, because they are one letter away from a literal: `full` and `pull` (`null`)
  and `tree` (`true`). They stay manual.
- **The speed tests are still not reliably green.** Several inputs take 4 to 5 s of the 5 s for the validation
  at 10 MB, so a busy laptop is enough to fail one. The limits did not change.
- The other open points of phases 1 to 3 are unchanged.

## Review that tries to break the repair

The step 3 reviewer did not build the step and tried to break it: 180,000 random inputs against its own checker
and 1.5 million forged repairs. It found no serious fault. Step 4 added tests and changed no engine code, so no
second review ran.
