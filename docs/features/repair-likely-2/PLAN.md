# Two more likely repairs

Status: reviewed by Codex once (`REVIEW.md`), approved by the user on 2026-12-29 for all steps.
**Section A is not built.** It failed three safety reviews, and the user dropped it on 2026-12-30.
Inputs such as `{"age:" 30}` stay manual. Only section B is built.
Builds on `docs/features/repair-rules/PLAN.md` (finished).

Both repairs are **likely**, never safe: the preview names the assumption and the user must accept it.
Both are deliberately narrow: **the new repair must be the only thing wrong with the input.** An input
that also needs any other change stays as it is today.

## A. One colon or comma typed inside the quotes (not built)

| Input | Choice 1 (move the sign out) | Choice 2 (keep the text, add a sign) |
| --- | --- | --- |
| `{"age:" 30}` | `{"age": 30}` | `{"age:": 30}` |
| `["red," "green"]` | `["red", "green"]` | `["red,", "green"]` |
| `{"a":1 ",b":2}` | `{"a":1, "b":2}` | `{"a":1, ",b":2}` |

Always two choices, none preselected. All of these conditions must hold, else the input stays manual:

- Exactly one place in the input has this mistake. `["red," "green," "blue"]` has two: manual.
- The sign is a plain `:` or `,` (not escaped, not full-width), the very first or last character of
  the text, with no space between it and the quote. No other character of the text changes.
- Only one side has the sign: `["red," ",green"]` is manual (three meanings).
- With the sign kept, the input has exactly one meaning. `"a:" 1` alone, `{"k":[1,"b:" 2}` and
  `{"n:" 1<line break>}` have more: manual.
- With the sign moved, no property name appears twice in one object: `{"age":1,"age:" 2}` is manual.
- Both choices pass the verifier. If one fails, no choice is shown.

Not included: closers inside quotes (`{"city": "Dhaka}"`), and `=`, `=>`, `;`.

## B. A plain word as a property value

`{"a": John}` becomes `{"a": "John"}`, with the assumption "`John` is text". Several such words in one
input are allowed, each with its own assumption. All conditions must hold, else manual:

- The property name is written in double quotes and its `:` is in the original input.
- The value is one word of ASCII letters, and the next character after any spaces is `,` or `}`.
  A line break or the end of the input is not enough: the word may be cut or continue.
- The word is not, in any mix of capitals: `true`, `false`, `null`, `none`, `nil`, `undefined`, `nan`,
  `inf`, `infinity`; not two of these joined (`truefalse`); and not one letter added, removed,
  replaced or swapped with its neighbour away from `true`, `false` or `null` (`flase`, `nul`).
- `True`, `False`, `None` keep their existing repair. Words in lists stay manual.

## Steps

Codex writes the code and tests; Claude checks each diff, runs the tests and commits. One commit for
each step. A reviewer who did not build the step reviews it for code and repair safety; steps 2 and 3
also get a UI review (`doc/agent-workflow.md`, repair-sensitive UI task).

1. **Documents.** `doc/brd.md`; `doc/prd.md` 8.3 (its three "manual" examples), 8.5 and 8.6; note
   that B replaces the `{"a":John}` part of rule R6; case 17 in
   `docs/features/repair-rules/CASES.md` (24 safe, 13 likely, 23 manual); extend the reporting
   exception of `AGENTS.md` 14.1 to this plan.
2. **Repair A.** Dropped, see above. Failing tests first, including every "manual" input above and forged repairs.
3. **Repair B.** The same, including every refused word, `{a:b}`, `{"a"=John}`, `{"a":John` and
   `{"a":John<line break>"Smith"}`.
4. **Final checks.** Random tests with the mistake of B, all commands of `AGENTS.md` 15, a separate
   review that tries to break repair B. Report in
   `doc/execution-reports/repair-rules/phase-4.md`.

Each engine step includes, in the same commit:

- The button and the error message (`repairOutlook.ts`, `locateErrors.ts`, `worker/diagnostics.ts`),
  with a test that validation creates no candidate.
- The assumption contract in `domain/repair.ts`, an independent check in `assumptionChecks.ts`,
  `verifyCandidate.ts` and `edgeChecks.ts`, and forged repairs that it must reject.
- The dialog text and labels (`AssumptionBox.tsx`, `assumptionParts.ts`), checked at 320 px and by keyboard.
- The change limit (`limits.ts`) and the existing tests whose outcome changes
  (`broken-json-cases.ts`, `brokenJson`, `textEdges`, `repairForms`, `likelyChecks`, `repairVerifier`,
  `repairRandom`, `namedErrors`).

## Known risk

The speed tests do not pass on the current laptop (see the phase 3 report). Each step is compared with
the commit before it on the same machine, with new 10 MB inputs for each rule.
