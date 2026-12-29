## 1. The documentation step leaves a direct contradiction

**Problem.** `docs/features/repair-likely-2/PLAN.md:39-40` proposes updating PRD 8.5 and 8.6. However, `doc/prd.md:531-546` explicitly requires manual editing for all three examples in A. The approved R6 in `docs/features/repair-rules/PLAN.md:43` also prohibits B.

**Why it matters.** An implementation following the new plan would violate an unchanged product requirement.

**Suggested fix.** Update PRD 8.3 as well. Specify which edge cases become choices and which remain manual. Explicitly supersede the relevant part of R6, preserving the historical phase results in `docs/features/repair-rules/CASES.md`.

## 2. A single missing separator can have three meanings

**Problem.** A assumes two choices per mistake. Consider `["red," ",green"]`.

| Interpretation | Result |
|---|---|
| Move the left comma | `["red", ",green"]` |
| Move the right comma | `["red,", "green"]` |
| Keep both commas as data | `["red,", ",green"]` |

The same problem occurs with `{"a:" ":b"}`.

**Why it matters.** Offering only two choices hides a supported interpretation, violating `doc/brd.md:175-185` and PRD 8.3.

**Suggested fix.** Examine both adjacent text edges independently. Generate every distinct supported interpretation or require manual editing.

## 3. A overlaps with existing missing-quote repairs

**Problem.** Consider this input:

```text
{"n:" 1
}
```

A introduces two interpretations, but the existing missing-name-quote and missing-line-quote rules produce a third.

- `{"n":1}`
- `{"n:":1}`
- `{"n":" 1"}`

I confirmed that the existing verifier accepts the third interpretation, including its leading space.

**Why it matters.** The alternatives change both the property name and the value type. Running A before the existing likely search could hide the string interpretation.

**Suggested fix.** Combine alternatives from `src/engine/repair/textReadings.ts`, `src/engine/repair/likelyReadings.ts` and `src/engine/repair/likelySearch.ts` before deciding the outcome. Add this exact regression case.

## 4. A can hide structural interpretations

**Problem.** The plan does not address inputs that already have alternative structures.

- `"a:" 1` can represent `{"a":1}`, `{"a:":1}` or `["a:",1]`.
- `{"k":[1, "b:" 2}` can represent `{"k":[1,"b:",2]}`, `{"k":[1],"b:":2}` or `{"k":[1],"b":2}`.

The relevant paths are `src/engine/repair/rules.ts:398-429` and `src/engine/repair/meanings.ts`.

**Why it matters.** Moving punctuation before resolving structure can change an array item into a property or discard an alternative placement of a closing bracket.

**Suggested fix.** Evaluate punctuation separately for each structural interpretation. Apply the four-meaning limit across the complete input. Keep unsupported combinations manual.

## 5. The current engine can return an incomplete set of choices

**Problem.** `src/engine/repair/candidates.ts:45-54` counts a meaning before verification and discards candidates that fail. `src/engine/repair/analyzeJson.ts:55` returns ambiguous whenever at least two candidates survive.

**Why it matters.** Three meanings with two successful verifications would produce two visible choices. That directly violates the plan's requirement that an unavailable meaning makes the entire input manual.

**Suggested fix.** Require every distinct meaning to have a verified candidate before returning choices. Add tests for three meanings with one rejection and four meanings with one rejection.

## 6. A does not define how to preserve escaped punctuation and surrounding whitespace

**Problem.** Existing edge detection recognizes decoded escapes, Unicode equivalents and surrounding whitespace. The plan does not specify what moving those characters means.

| Input | Risk |
|---|---|
| `{"age: " 30}` | Removing the space changes the key |
| `{"age\u003a" 30}` | Removing part of an escape corrupts the string |
| `{"age：" 30}` | Replacing a full-width character changes decoded data |
| `["a\\u002c" 1]` | Treating literal backslash text as a comma |
| `["a,," 1]` | Removing both commas changes additional data |

**Why it matters.** BRD 7.6 protects every decoded text character outside the named assumption.

**Suggested fix.** Define the exact source range of a movable character. Preserve every other decoded character, including whitespace. Keep unsupported forms manual. Update `src/engine/repair/textEdges.ts` and independently verify the original spelling in `src/engine/repair/edgeChecks.ts`.

## 7. Moving punctuation can create duplicate property names

**Problem.** `{"age":20,"age:" 30}` can become `{"age":20,"age":30}`. Escaped equivalents can produce the same collision.

**Why it matters.** The current strict JSON check accepts duplicate names. Consumers using `JSON.parse` can silently lose the first value. The repository already treats duplicate names as significant in `src/engine/json/inspect.ts` and `src/engine/repair/outerAssumption.ts`.

**Suggested fix.** Detect newly introduced collisions using decoded names within the same object. Require manual editing when the move introduces a collision that cannot be offered reliably.

## 8. The verifier cannot currently represent both choices in A

**Problem.** Three existing restrictions conflict with A.

- `src/engine/repair/edgeChecks.ts` rejects the keep-and-insert choice.
- `src/engine/repair/verifyCandidate.ts:370-385` requires an assumption to own an edit inside its range.
- `src/engine/repair/editChecks.ts` treats ordinary text rewrites as meaning-preserving changes.

The keep choice changes nothing inside the text. The move choice removes data inside the text and inserts syntax outside it.

**Why it matters.** Simply removing the existing edge guard could allow an undeclared punctuation deletion or a keep choice classified as safe.

**Suggested fix.** Define explicit assumption and edit contracts for both interpretations in `src/domain/repair.ts`. Independently verify the original edge, missing separator, exact removal, insertion position and unchanged remaining text in `src/engine/repair/assumptionChecks.ts` and `src/engine/repair/verifyCandidate.ts`. Retain rejection of undeclared moves.

## 9. B contradicts existing literal repairs and misses protected words

**Problem.** The phrase “stay manual, in any mix of capitals” conflicts with existing behavior.

- `true`, `false`, `null` are valid JSON values.
- `True`, `False`, `None` already receive likely repairs under PRD 8.5.
- `Inf` is missing from B's exclusions, although `src/engine/repair/looseForms.ts` and `src/engine/repair/sourceReader.ts` recognize it as value-like.
- `{"a":truefalse}` satisfies the proposed letters-only rule but is explicitly protected by `tests/engine/repairComparison.test.ts:121-175`.

**Why it matters.** B could convert malformed literals into strings or disable existing valid repairs.

**Suggested fix.** Give existing JSON and Python literal rules precedence. Explicitly exclude `inf` and concatenated literals. Define the typo calculation to include insertion, deletion, substitution and adjacent transposition, since `flase` requires transposition.

## 10. B does not establish that the word is a complete property value

**Problem.** A line ending alone does not establish a value boundary.

```text
{"a":John
"Smith"}
```

After quoting `John`, the existing engine recognizes two structural repairs for the resulting input. Another problematic input is `{"a":John` at EOF, where the word may be incomplete.

The plan also leaves `{a:b}`, `{"a"=John}`, `{"a"=>John}` and `{"a:" John}` unspecified.

**Why it matters.** `src/engine/repair/textReadings.ts:285-292` treats `=`, `=>` and `:` as the same branch state. Applying B after other repairs can therefore broaden the rule beyond its stated scope.

**Suggested fix.** Require a literal colon in the original input and verify the enclosing property context independently. Define whether bare property names qualify. Distinguish EOF from a real line break and examine the next significant token before accepting a line boundary.

## 11. Eligibility and diagnostics are missing from both implementation steps

**Problem.** The existing engine rejects these inputs before the user can request analysis.

- `src/engine/repair/grammar.ts:418,466` marks edge separators doubtful.
- `src/engine/repair/repairOutlook.ts:47-58` blocks unresolved readings.
- `src/engine/repair/textReadings.ts:157-169` treats unknown words as possible property names requiring a colon.
- `src/engine/repair/likelyReadings.ts:41` skips inputs such as `{name:John}`.
- `src/engine/repair/locateErrors.ts:541-544` marks edge problems manual.
- `src/worker/diagnostics.ts` supplies the existing manual messages.

**Why it matters.** Implementing candidate generation alone can leave Repair JSON disabled or display contradictory guidance.

**Suggested fix.** Include eligibility and diagnostic changes in each engine step. Test worker validation separately from user-triggered analysis, including proof that validation never generates or verifies candidates.

## 12. Combined repairs require changes to closed allowlists

**Problem.** `src/engine/repair/outerAssumption.ts:33-55` and `src/engine/repair/structureChanges.ts:138-155` explicitly enumerate permitted companion edits.

Examples requiring a decision include:

- `"a":John,"b":2`
- `{"a":John}` followed by another complete document on a new line
- `{"a:" True}`
- `{"a:" 30,"b":John}`

**Why it matters.** New assumptions can pass their individual checks and still fail combined verification. Conversely, adding them globally can accidentally permit forbidden combinations.

**Suggested fix.** Specify supported combinations before implementation. Update both allowlists narrowly and add positive and forged negative tests. Preserve the existing restrictions on comments, rewritten numbers and missing closers.

## 13. The preview needs explicit implementation work

**Problem.** `src/components/errors/AssumptionBox.tsx:15-25` has an exhaustive assumption-message map. `src/components/errors/assumptionParts.ts` associates edits with assumptions by kind and containment. `src/engine/repair/likelyReadings.ts` generates labels primarily from alternative text endings.

**Why it matters.** A could produce indistinguishable choice labels, an unchanged before-and-after assumption, or a highlighted deletion without its corresponding insertion. PRD 8.3 and 8.6 require users to understand every assumption and change.

**Suggested fix.** Add distinct move and keep labels, describe the affected key or value, and link each assumption to all its edits. Test both choices with the real worker in `e2e/likely-repair.spec.ts`, including keyboard navigation, no preselection and the 320 px layout.

## 14. Existing tests contradict the planned outcomes

**Problem.** Updating the Markdown case table alone leaves executable expectations unchanged.

| File | Required change |
|---|---|
| `tests/fixtures/broken-json-cases.ts:145-150` | Change case 17, eligibility, expected result and assumption |
| `tests/engine/brokenJson.test.ts:37` | Update outcome totals |
| `tests/engine/textEdges.test.ts` | Separate newly supported choices from remaining manual cases |
| `tests/engine/repairForms.test.ts:167-174` | Resolve `John` and `{a:b}` expectations |
| `tests/engine/likelyRepair.test.ts:131-152` | Cover the newly available competing interpretations |
| `tests/worker/namedErrors.test.ts:241` | Check the new diagnostic and repair state |
| `tests/engine/likelyChecks.test.ts` | Register new assumption kinds |
| `tests/engine/repairVerifier.test.ts` | Register new kinds and retain undeclared-edit rejection |
| `tests/engine/repairRandom.test.ts:417-461` | Extend the exhaustive edit rules and expected outcomes |

**Why it matters.** Several files use exhaustive TypeScript records. Deferring all test changes until step 4 leaves earlier commits unable to pass type checking.

**Suggested fix.** Update the relevant contracts and executable expectations within each implementation step. Give randomized A cases their own expected set of meanings, since the existing single-result comparison cannot validate ambiguous repairs.

## 15. The performance plan does not exercise the new failure modes

**Problem.** Each independent punctuation ambiguity can double the number of interpretations. Three ordinary sites already produce eight combinations. A large input can contain hundreds of thousands. B also introduces potentially large numbers of word checks and assumptions.

`src/engine/repair/limits.ts:137-148` does not currently count bare property-value rewrites. `tests/fixtures/ruleInputs.ts` contains no workloads for either new rule.

**Why it matters.** Comparing existing speed tests with the preceding commit can miss exponential branching, excessive memory use and incorrect enforcement of PRD 8.4's change limit.

**Suggested fix.** Bound branching during enumeration, before constructing complete candidate strings. Add 1, 5 and 10 MB workloads for one ambiguity, four meanings, excessive ambiguities, repeated bare words and very long words. Test the change-limit boundary and compare the final implementation against the original baseline as well as each preceding commit.

## 16. The reporting and review instructions do not cover this plan

**Problem.** Step 4 specifies `doc/execution-reports/repair-rules/phase-4.md`, but `AGENTS.md` §14.1 limits that reporting exception to `docs/features/repair-rules/PLAN.md`. The new plan is separate. Its single independent reviewer also does not specify the required specialist reviews.

**Why it matters.** The proposed execution process conflicts with the repository's mandatory workflow.

**Suggested fix.** Explicitly extend the approved exception to this plan or follow the standard reporting workflow. Identify the Repair Safety, Code and UI reviews required by `doc/agent-workflow.md` for the affected steps.

---

I used read-only repository inspection and direct in-memory engine probes to verify the existing behavior. No files were changed. The full test and performance suites were not run.