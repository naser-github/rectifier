# Second and final review of `docs/features/repair-rules/PLAN.md`

**Verdict: Phase 1 cannot start as written.**

I found **5 high, 8 medium and 2 low new findings**. Two directly affect phase 1 implementation. The outstanding approval and workflow requirements also prevent starting.

I checked all 60 inputs against the current worker using read-only, in-memory execution. I also checked the proposed outcomes against the written rules and validated example repaired text for all 36 proposed successful repairs.

No files were changed. I did not run the full test suite or browser benchmarks.

# Part 1 — Status of the first 18 findings

These statuses measure whether the revised plan addresses each finding. The proposed implementation does not yet exist.

| # | Original finding | Status | Reason |
|---|---|---|---|
| 1 | Verifier accepts invented structure | **Resolved** | Step 4b requires structural verification, permitted edit kinds and all four adversarial examples. |
| 2 | Verification shares the search reader | **Resolved** | Step 4b explicitly requires an independent reader without imports from the search tokenizer or scanner. |
| 3 | Multiline ambiguity shipped as safe | **Partly resolved** | R9 moves multiline repairs to likely, but its required two-choice example cannot be produced by Step 10. |
| 4 | Number normalization creates false boundaries | **Resolved** | R3 and Step 7 explicitly prohibit the identified combinations with missing commas and non-breaking spaces. |
| 5 | Single quotes reopen data splitting | **Partly resolved** | The original examples remain manual, but the guard omits the new separators introduced in Step 6. |
| 6 | Hidden comma and whitespace assumptions | **Partly resolved** | Step 10 discloses the chosen interpretation, but competing interpretations are still deliberately discarded. |
| 7 | Comment removal loses data or merges values | **Partly resolved** | Replacement with spaces prevents fusion, but apparent properties inside comments can still disappear when a closer exists elsewhere. |
| 8 | Preview conceals important assumptions | **Partly resolved** | Step 8 requires full, paginated disclosure, but exact occurrence identification and disclosure of combined changes remain incomplete. |
| 9 | Memory protection misses lexemes and candidates | **Partly resolved** | Step 4a introduces a memory target, but the specified representation can exceed it and other allocations remain unbounded by that target. |
| 10 | Unreproducible 60-case targets | **Resolved** | All 60 exact inputs are present, and I reproduced the six safe outcomes and six enabled buttons. |
| 11 | Verification contract updated too late | **Resolved** | Step 4b introduces the new verification contract before semantic repairs are enabled. |
| 12 | Closer search misses earlier alternatives | **Resolved** | Step 6 explicitly requires exploring earlier positions, including semicolon boundaries, and tests both meanings. |
| 13 | Incomplete test migration | **Partly resolved** | The table covers more behavioral changes but still excludes required verifier and edit-contract migrations. |
| 14 | Step 3 cannot see hidden diagnostics | **Partly resolved** | `App.tsx` is included, but uncertainty discarded before the worker response remains unavailable. |
| 15 | Comment detection corrupts positions | **Resolved** | Step 2 requires joint quote/comment recognition and a regression test for the astral-character offset. |
| 16 | Missing performance acceptance criteria | **Partly resolved** | Numeric timing targets and per-search limits are specified, but the memory measurement and browser acceptance coverage remain incomplete. |
| 17 | Random corruption assumed reversible | **Partly resolved** | The two groups address collisions, but the second group's literal character-preservation assertion is impossible for syntax repairs. |
| 18 | Incomplete specification and execution gates | **Partly resolved** | Specification coverage and ordering are corrected, but R7 and R8 still conflict with mandatory project workflow requirements. |

# Part 2 — New findings

## High severity

### 1. Safe-first search can conceal a second supported meaning

**Location:** `docs/features/repair-rules/PLAN.md:27–29,196–199,223–229`

Consider this input with an actual line break.

```text
{"a: " 1,
"b":2}
```

I confirmed that the current engine returns **safe** with this result.

```json
{"a: ": 1, "b":2}
```

Step 10 also permits this interpretation.

```json
{"a": " 1", "b":2}
```

The second interpretation inserts a closing quote before the colon and another before the final comma on the first line.

The property name changes from `a: ` to `a`. The value changes from a number to a string.

Step 8 says the likely search runs only when the safe search finds nothing. Consequently, the second supported interpretation is never discovered.

**Why it matters:** A successful safe search does not establish that the input has one reasonable meaning. Independent verification of the first candidate cannot establish that either.

**Suggested fix:** Check for competing supported interpretations before returning safe. At minimum, detect overlap between existing safe rules and the new likely rules. Return choices or manual guidance when their meanings differ. Add this regression before enabling Step 10.

### 2. Step 5's quote guard does not recognize Step 6's separators

**Location:** `docs/features/repair-rules/PLAN.md:150–153,163–166`

Consider:

```text
['a";"b']
```

Step 5 permits escaping both inner double quotes because neither is adjacent to a character on its prohibited list.

The resulting single string would be:

```json
["a\";\"b"]
```

Another reasonable interpretation, using Step 6's semicolon separator, is:

```json
["a","b"]
```

The same issue occurs with apparent properties.

```text
{'a':'x";"admin"="true'}
```

This passes the written adjacency test despite containing a plausible property boundary using two newly supported separators.

**Why it matters:** The protection introduced for the original quote-splitting finding becomes incomplete as soon as Step 6 ships.

**Suggested fix:** Define the guard against all supported structural separators, including `;`, `=` and `=>`. Test combinations across single quotes, curly quotes and backticks. Prefer checking for plausible structural alternatives over maintaining an isolated punctuation list.

### 3. Step 2 introduces a way around the existing memory preflight

**Location:** `docs/features/repair-rules/PLAN.md:94–107`, `src/engine/repair/limits.ts:78–84`, `src/engine/repair/locateErrors.ts:61–93`

Consider this approximately 2 MB input.

```ts
'# "\n[' + "0 ".repeat(1_000_002) + "]"
```

I tested the existing limit function in memory.

| Reading | Limit result |
|---|---|
| Current preflight | No breach |
| After treating the first line as a `#` comment | Changes limit exceeded |

The existing preflight reads the double quote after `#` as the beginning of a string consuming the rest of the document.

Step 2 introduces hash-comment recognition. Its diagnostic reader will expose more than a million missing commas that the preflight did not count.

The current diagnostic implementation materializes lexemes and errors before truncating the returned diagnostics.

**Why it matters:** This can introduce a memory failure during automatic validation in phase 1, before Step 4a's memory improvement. Step 2 does not own `limits.ts`.

**Suggested fix:** Include `src/engine/repair/limits.ts` in Step 2. Ensure its recognition of comments and quote boundaries agrees with the diagnostic reader, or enforce independent allocation limits inside diagnostic scanning. Add this exact regression.

### 4. Step 4b's structural invariants conflict with existing required choices

**Location:** `docs/features/repair-rules/PLAN.md:132–146`, `src/engine/repair/rules.ts:104–141,157–198`, `tests/engine/repairCoverage.test.ts:67–93`

The plan says existing containers and the role of a name or value never change.

However, these existing choices must continue to work.

| Input | Existing required results |
|---|---|
| `"name" "John"` | `{"name": "John"}` and `["name", "John"]` |
| `{"a":1 2}` | `{"a":[1, 2]}` and `[{"a":1}, 2]` |
| `[[1 2]` | `[[1, 2]]` and `[[1], 2]` |

I reproduced the latter two examples.

The first example assigns different roles to the first string. The second changes where the adjacent value belongs and replaces an existing closing brace in one interpretation. The third changes which array owns `2`.

Step 4b allows certain opening brackets, but that permission alone does not explain these other structural changes.

**Why it matters:** A literal implementation can reject required choices. A broad exception can weaken the new verifier enough to admit unrelated structural changes.

**Suggested fix:** Define explicit structural transformations for each existing ambiguous rule. Specify which token roles are unresolved in the original, which containers may be introduced, and which relationships each transformation may establish. Require positive and forged-candidate tests for each transformation.

### 5. The new closer rule can make candidate descriptions quadratic

**Location:** `docs/features/repair-rules/PLAN.md:163–172,257–258`, `src/engine/repair/rules.ts:209–210,228–239`

Consider:

```ts
"[" + '{"a":[0},'.repeat(100_000) + '{"a":[[1,2]}]'
```

This input is under 1 MB. Step 6 can repair each repeated object by adding one internal `]`. The final object introduces two possible meanings.

When choices exist, `describeClosers()` currently performs this operation for each missing closer.

```ts
input.slice(0, fix.startOffset).split(/\r\n|\r|\n/u)
```

With 100,000 internal closers, the cumulative prefixes contain approximately 45 billion characters per candidate. The summary also grows to contain 100,000 repeated descriptions.

This is a complexity calculation, not a measured execution time.

**Why it matters:** The new rule makes this workload reachable. It can exceed the analysis budget and create an enormous choice label despite having only two meanings and remaining below the change limit.

**Suggested fix:** Compute locations in one pass. Describe shared changes once and describe only the distinguishing changes on each choice. Add a repeated-internal-closer performance fixture with one ambiguous ending.

## Medium severity

### 6. The R9 two-choice acceptance example cannot produce its second choice

**Location:** `docs/features/repair-rules/PLAN.md:44–45,225–228,235`

The revised plan uses:

```text
["a,
" 2, 3]
```

The multiline interpretation works.

```json
["a,\n", 2, 3]
```

The competing interpretation would need:

```json
["a", " 2", 3]
```

But the second line contains ` 2, 3]`. Step 10 permits closing at the end of a line or before its final comma. This line ends with `]`, contains a comma followed by more content, and has no subsequent line.

The second closing quote cannot be inserted under the written rule.

**Why it matters:** The acceptance test requires behavior the implementation is forbidden to produce.

**Suggested fix:** Restore the three-line example from the first review.

```text
["a,
" 2,
3]
```

Both interpretations can then follow the written rules.

### 7. The non-breaking-space rule contradicts the test migration table

**Location:** `docs/features/repair-rules/PLAN.md:182,186–189,268`, `tests/engine/repairComparison.test.ts:107–115`

The existing test uses:

```ts
"[1,\u00a0]"
```

Step 7 permits replacing the non-breaking space because it is not between two values.

The intermediate input becomes:

```json
[1, ]
```

I confirmed that the existing engine repairs this to `[1 ]` as safe.

The migration table says the non-breaking space in this test remains manual.

**Why it matters:** Both requirements cannot pass together without another contextual restriction.

**Suggested fix:** Explicitly refuse non-breaking-space replacement when it would turn an apparent empty array item into a removable trailing comma. Preserve case 48 separately.

### 8. Step 4b cannot pass the unchanged-test requirement

**Location:** `docs/features/repair-rules/PLAN.md:53,132,141–146,261–273`

The migration table omits these tests.

| File | Required migration |
|---|---|
| `tests/engine/repair.test.ts:200–237` | Expected edit objects need the new repair kind. |
| `tests/engine/repair.test.ts:270–284,438–458` | Manually constructed edits need the new contract. |
| `tests/engine/repair.test.ts:301–305` | Exact equality still requires `exactSourcePreserved: true`, which Step 4b removes. |
| `tests/engine/repairComparison.test.ts:20–25` | The typed edit factory lacks the new kind. |
| `tests/components/RepairDiff.test.tsx:10–17` | The typed edit factory lacks the new kind. |

The verification equality assertion is an unavoidable failure even if the edit-kind requirement is implemented through a separate internal type.

**Why it matters:** The plan prohibits changing these tests while requiring a contract change that breaks them.

**Suggested fix:** Add the missing migrations to the table. Distinguish unchanged business outcomes from necessary assertion and contract migrations. Preserve existing rejection coverage.

### 9. Step 4a's proposed number arrays can exceed the memory target

**Location:** `docs/features/repair-rules/PLAN.md:120–125`, `src/engine/repair/scan.ts:20–30,108–186`

I measured storage for 10,485,760 entries in the repository's Node environment, version 26.11.1.

| Representation | Measured retained storage |
|---|---:|
| Three preallocated ordinary JavaScript number arrays | 240 MiB |
| Two `Uint32Array` buffers and one `Uint8Array` buffer | 90 MiB |

These are storage measurements only. They exclude the scanner, input, candidates, verification and UI.

The scanner also needs to retain `isString`, `isSingleQuoted` and `isMalformed`, which the proposed three-field representation does not explicitly describe.

**Why it matters:** A straightforward implementation using `number[]` can fail the 200 MiB acceptance criterion before scanning begins.

**Suggested fix:** Specify packed typed arrays, encode the flags alongside the kind, and define the capacity and growth strategy. Count backing buffers in the measurements because JavaScript heap measurements alone can miss them.

### 10. Step 4b has no enforceable memory design for its independent reader

**Location:** `docs/features/repair-rules/PLAN.md:124–125,139–140,257–258`, `src/engine/repair/candidates.ts:21–48`, `src/engine/repair/verifyCandidate.ts:61–99`

The independent reader is feasible on 10 MB inputs. The proposed acceptance gate does not establish how it must operate.

A second materialized representation using the compact layout from finding 9 would require another approximately 90 MiB on the dense fixture. Materializing both original and repaired representations would require approximately 180 MiB more.

Other allocations include:

- Up to four repaired texts and their edit lists.
- The full JSON tree built during validation by `src/engine/json/reader.ts:121–144`.
- Worker response copies.
- Assumptions and their preview content.

The stated 10% allowance uses a single-error fixture as its reference and does not define which allocations or execution stages count.

**Why it matters:** An implementation can satisfy the isolated scanner target and still exceed available memory during verification, validation or preview.

**Suggested fix:** Require an iterative, streaming verifier with bounded lookahead and an explicit container stack. Compare source and repaired events without retaining two token lists. Measure peak memory separately for dense values, dense edits, multiple candidates, long strings and large assumption lists.

**Buildability conclusion:** Step 4a is feasible with an amended storage specification. Step 4b is feasible with streaming verification and explicit structural exceptions. Neither step has a sufficiently precise acceptance contract as written.

### 11. Step 3 loses uncertainty when it occurs after diagnostic truncation

**Location:** `docs/features/repair-rules/PLAN.md:110–116`, `src/worker/diagnostics.ts:291–301`, `src/domain/workerProtocol.ts:66–73`, `src/hooks/useWorkspaceController.ts:153–159`

I reproduced this input.

```ts
"[" + '{"a":1,},'.repeat(9_999) + "1} @"
```

The engine locates 10,000 confirmed errors followed by one uncertain error at `@`.

The worker returns exactly 10,000 diagnostics, all confirmed.

`App.tsx` therefore cannot detect that an uncertain diagnostic was hidden. Its proposed flag will be false.

**Why it matters:** Step 3 promises to warn whenever uncertain errors are hidden. The assigned UI files cannot recover information that has already been discarded.

**Suggested fix:** Compute `hasUncertainDiagnostics` before truncation. Carry it through the worker response, workspace validation state, controller and reducer. Expand Step 3's owned files and add a truncation-boundary test.

### 12. The likely choice dialog can present empty or misleading choice labels

**Location:** `docs/features/repair-rules/PLAN.md:196–212`, `src/engine/repair/rules.ts:209–213,228–239`, `src/engine/repair/analyzeJson.ts:46–52`, `src/components/errors/RepairChoiceDialog.tsx:138–150`

The current implementation assumes that ordinary scan choices differ only by missing closers.

For the corrected R9 example, neither choice needs a missing bracket or brace. Passing those fixes through `describeClosers()` produces an empty summary.

That summary supplies the radio button's label. The current ambiguous guidance also says both choices preserve the same data tokens, which is false for R9's different string and number interpretations.

**Why it matters:** Users may receive indistinguishable choices or an inaccurate assurance about data preservation. Keyboard and screen-reader users depend on meaningful labels.

**Suggested fix:** Require distinct choice labels describing the actual interpretations, including changes in value types and string contents. Add accessible-name assertions and separate guidance for assumption-based choices.

### 13. The assumption preview does not uniquely identify every occurrence

**Location:** `docs/features/repair-rules/PLAN.md:202–205,225–228`, `src/components/errors/diffParts.ts:88–92`, `src/components/errors/RepairDiff.tsx:102–126`

Consider:

```text
{"a":1/*note*/,"b":2/*note*/}
```

Both assumptions have identical text and the same line number.

Now consider a trailing-space decision:

```text
{"a":"x  ,
"b":2}
```

The decoded value depends on whether those spaces remain inside the string. A plain text description can make that distinction invisible.

Step 8 requires a line number and full text but does not require a source offset, column, visible whitespace representation or corresponding resulting value.

**Why it matters:** A list can contain every assumption while still leaving users unable to identify its exact location or effect. The existing diff can also hide the corresponding syntax edits.

**Suggested fix:** Record exact original ranges for every assumption. Display line and column, visible whitespace and the relevant before-and-after value. Provide navigation from each assumption to its corresponding change, including changes outside the initial diff limit.

## Low severity

### 14. Two acceptance criteria require literal character preservation during character-changing repairs

**Location:** `docs/features/repair-rules/PLAN.md:228,237,247–250`

Case 37 requires replacing an actual line break with an escaped JSON newline.

The original line-break character is consequently absent from the repaired source, even though its decoded value is preserved.

Likewise, Step 12's collision example `[12,]` becomes `[12]`. A comma necessarily disappears.

**Why it matters:** The literal assertions can reject correct repairs.

**Suggested fix:** Define preservation in terms of accounted-for source ranges, authorized syntax edits and independently verified decoded data. Apply literal source preservation only to unchanged protected ranges.

### 15. Step 8 requires comments before Step 9 implements them

**Location:** `docs/features/repair-rules/PLAN.md:211–219,275–277`

Step 8 requires a document containing 1,000 comments to display every comment. Step 9 introduces comment removal and its associated assumptions.

**Why it matters:** With sequential commits and passing checks at every step, a real worker-to-dialog comment test cannot pass at Step 8.

**Suggested fix:** Use a synthetic likely candidate with 1,000 assumption records for Step 8's component test. Move the real 1,000-comment integration test to Step 9.

# All 60 target cases

I checked every row in `docs/features/repair-rules/CASES.md:7–66`.

The following table accounts for each case exactly once.

| Cases | Today | Phase 2 | Phase 3 | Rule responsible |
|---|---|---|---|---|
| 1, 2, 3, 6, 10, 25 | Safe | Safe | Safe | Existing rules |
| 4, 7, 8, 9, 26 | Manual | Safe | Safe | Step 6 |
| 11, 12, 13, 14, 38 | Manual | Safe | Safe | Step 5 |
| 15, 16, 42, 43, 47, 48, 49, 51 | Manual | Safe | Safe | Step 7 |
| 18, 22, 23, 24 | Manual | Manual | Likely | Step 9 |
| 29, 30 | Manual | Manual | Likely | Step 11 |
| 31, 32, 33, 34, 37, 60 | Manual | Manual | Likely | Step 10 |
| 5, 17, 19, 20, 21, 27, 28, 35, 36, 39, 40, 41, 44, 45, 46, 50, 52, 53, 54, 55, 56, 57, 58, 59 | Manual | Manual | Manual | Explicit refusals or unsupported syntax |

| Outcome | Measured today | Phase 2 target | Phase 3 target |
|---|---:|---:|---:|
| Safe | 6 | 24 | 24 |
| Likely | 0 | 0 | 12 |
| Ambiguous | 0 | 0 | 0 |
| Manual | 54 | 36 | 24 |
| **Total** | **60** | **60** | **60** |

**I found no definite unreachable outcome among the 60 individual fixtures**, provided the following interpretations are adopted.

- **Case 33:** The final comma is assumed to be syntax, as Step 10 specifies. Its alternative ownership remains a deliberate product decision.
- **Case 37:** Preservation means decoded string content. Literal source preservation would fail.
- **Case 49:** The opening Markdown fence permits the `json` language identifier.
- **Case 58:** A single comma at end of input remains evidence of truncation. Step 6's extra-comma removal must not consume it.
- **Case 60:** Step 10 must support repeated closing-quote recovery followed by normal missing-comma recovery in the same document.

For case 60, the written rules can produce:

```json
{
  "name": "John",
  "active": true,
  "contact": {
    "city": "Dhaka",
    "email": "john@example.com"
  },
  "roles": [
    "editor",
    "viewer"
  ]
}
```

I validated this result through the current worker, together with example results for the other 35 successful targets.

The future totals remain targets. Validating example output establishes that the intended results are valid JSON. It does not prove that the future search and independent verifier will produce them uniquely.

The 60 cases also contain no final ambiguous outcome. The separate ambiguity tests therefore remain essential.

# Phase 1 readiness

| Step | Ready? | Blocking issue |
|---|---|---|
| 0 — Write the rules | **No** | Decisions remain unapproved. The reporting and reviewer exceptions are incomplete. |
| 1 — Freeze the 60 cases | **Yes, technically** | The measured baseline matches the acceptance criterion exactly. |
| 2 — Improve messages | **No** | New comment recognition can bypass the existing allocation preflight. |
| 3 — Warn about uncertainty | **No** | The necessary uncertainty information can be discarded before reaching the UI. |

There is also an outstanding execution-policy conflict from finding 18 of the first review.

R7 proposes an exception only to `AGENTS.md` section 14. Task and epic reports are independently required by `AGENTS.md:39–41,427–429` and `doc/agent-workflow.md:541–595`.

R8 requires a second repair-safety agent from Step 4a onward. Step 2 already changes repair-engine code, and Step 3 changes user-facing behavior. Their applicable specialist reviews remain mandatory under `AGENTS.md:77–100` and `doc/agent-workflow.md:239–252`. A Claude-only implementation also needs explicit capability-tier and reasoning assignments.

The minimum changes needed before phase 1 are:

1. Resolve the safe-first ambiguity policy before recording it in the governing specifications.
2. Obtain approval for the decisions and a complete, project-specific reporting exception, or retain the existing reporting workflow.
3. Assign the required reviewers and routing for Steps 0–3.
4. Add diagnostic memory protection and `limits.ts` ownership to Step 2.
5. Carry uncertainty through the worker and workspace contracts in Step 3.

The remaining phase 2 and phase 3 findings can be addressed before their respective implementation phases.

**Final verdict: Phase 1 cannot start.** Step 1's baseline is reproducible, but Step 0 would formalize an unresolved safety decision, Step 2 can introduce a memory regression during automatic validation, and Step 3 cannot fulfill its stated behavior with its assigned files. The execution exceptions also remain unapproved.