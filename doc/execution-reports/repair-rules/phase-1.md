# Repair rules, phase 1: rules and messages

Plan: `docs/features/repair-rules/PLAN.md`. Date: 2026-12-27.

| Step | Commit | Result |
| --- | --- | --- |
| 0 rules | `70b6d77` | Done |
| 1 the 60 cases as a test | `7c8a071` | Done |
| 2 error messages | `d943b5b` | Done |
| 3 "more errors" note | this commit | Done |

## Agent runs

| Step | Role | Model | Reasoning | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| 0 | builder | Opus 5.6 | high | accepted after requirements review | 119375 tokens |
| 1 | builder | Sonnet 5.6 | medium | accepted | 88701 tokens |
| 1 | code reviewer | Opus 5.6 | high | PASS | 74823 tokens |
| 2 | builder, with one fix round | Opus 5.6 | high | 6 review findings fixed | 229152 tokens (last report) |
| 2 | code and repair-safety reviewer | Opus 5.6 | high | PASS; stopped once by the usage limit, then resumed | 131825 tokens (last segment) |
| 2 | UI reviewer | Sonnet 5.6 | medium | FAIL: 1 medium, 2 low; all fixed | 109331 tokens |
| 3 | builder | Opus 5.6 | high | done | 159117 tokens |
| 3 | code reviewer | Opus 5.6 | high | PASS, 2 low | Unavailable (not reported) |
| 3 | UI reviewer | Sonnet 5.6 | medium | PASS, 1 low | 66024 tokens |

The requirements review of every step was done by the orchestrator.

## Verification after step 3

`lint`, `format:check`, `architecture`, `typecheck` and `build` passed. Unit tests: 1461 passed. Browser tests:
97 passed. Not run: screen reader, real phone, other browsers than Chrome.

## Open points

- The tray says "fix this one" also when it lists several errors. The approved text was kept.
- After a structure error, later structure errors are not listed, so no "more errors" note appears for them.
- For a single-quoted text with `"` inside, the explanation names the wrong cause. Step 5 makes it repairable.
- `{''` enables Repair JSON although its colon error must be fixed by hand. `{"a":1 /* x }` also reports a
  missing brace. Both are older than this work.
