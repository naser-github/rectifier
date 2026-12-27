# Repair rules plan review

**9 high, 7 medium, 2 low findings.** I checked the repository and ran read-only, in-memory probes against the existing engine. No files were changed.

The proposed **25 safe, 11 likely and 24 manual** outcomes cannot be verified from the repository.

## High severity

### 1. The verifier accepts changes to JSON structure that invent data

**Location:** `docs/features/repair-rules/PLAN.md:100–107`, `src/engine/repair/verifyCandidate.ts:61–99`, `src/engine/repair/fingerprint.ts:31–38`

I directly tested the current verifier with matching edits. It returned `verified`, `dataPreserved: true` and `exactSourcePreserved: true` for all four transformations.

| Original | Accepted by verifier | Damage |
|---|---|---|
| `[1,]` | `[1,{}]` | Invents an empty object |
| `[1,]` | `[[1]]` | Adds nesting |
| `{"a":1,}` | `["a",1]` | Converts a key into a value |
| `{"a":[1],"b":2,}` | `{"a":[1,{"b":2}]}` | Moves a property into another container |

These were direct verifier probes. The current search does not necessarily generate these candidates.

The verifier discards syntax tokens before comparison. Empty containers disappear entirely, and keys and string values have the same fingerprint. Step 4's decoded-value comparison leaves this weakness intact.

**Suggested fix:** Independently verify structural changes against an explicit list of permitted edits and their grammatical contexts. Preserve existing container relationships, empty containers and key/value roles unless a specifically authorized structural repair explains the difference. Add all four cases as adversarial verifier tests.

### 2. Separate decoders do not make verification independent

**Location:** `docs/features/repair-rules/PLAN.md:46,100–105,151–155`, `src/engine/repair/tokenizer.ts:46–86,100–179`, `src/engine/repair/verifyCandidate.ts:61–65`

Search and verification currently share `iterateRepairTokens()`. A separate decoder cannot catch a shared mistake about where a string ends, which characters belong to a comment, or whether something is a property name.

Consider:

```text
["x
// keep this"]
```

If both paths incorrectly identify the second line as a comment, comparing their decoded tokens can approve the same mistake.

Step 10 also changes token boundaries. The original tokenizer can consume several intended properties as one string, making a one-to-one comparison impossible.

**Suggested fix:** Specify independent recognition of original source ranges, delimiters, escapes, comments and structural context. Require verification to account for every original character and independently validate each declared assumption. Add forged-candidate tests for each new rule before enabling it.

### 3. Phase 2 can classify a genuinely ambiguous multiline string as safe

**Location:** `docs/features/repair-rules/PLAN.md:109–121,154–155,176–189,215–216`

Consider this input with actual line breaks:

```text
["a,
" 2,
3]
```

Step 5 and the existing missing-comma rule can produce:

```json
["a,\n", 2, 3]
```

Step 10's end-of-line closing-quote rule can produce:

```json
["a", " 2", 3]
```

The second value changes type. The first string changes content. Both interpretations follow rules described in the plan.

Phase 2 would ship before Step 8 introduces competing readings. I confirmed that the current engine accepts the first interpretation as safe once the raw newline is escaped.

**Suggested fix:** Introduce competing-reading detection before enabling raw multiline repairs. Until that exists, keep potentially ambiguous multiline cases manual. Add this input as a regression test requiring choices or manual guidance.

### 4. Number normalization can turn expressions and grouped numbers into separate array items

**Location:** `docs/features/repair-rules/PLAN.md:27–28,134–146`, `src/engine/repair/scan.ts:352–365`

The existing scanner inserts commas between separated array values. Combining that behavior with Step 7 creates new unsafe interpretations.

| Input | Possible repair | Other reasonable meaning |
|---|---|---|
| `[1 +2]` | `[1, 2]` | Arithmetic expression |
| `["x" +1]` | `["x", 1]` | String concatenation |
| `[1 234]` with U+00A0 | `[1, 234]` | The number 1234 |
| `[1 .5]` | `[1, 0.5]` | A separated decimal point |

I confirmed the existing engine repairs `[1 234]` to `[1, 234]` and `["x" 1]` to `["x", 1]`.

Checking individual digits cannot detect these interpretations.

**Suggested fix:** Require an established value boundary for nonstandard numbers. Refuse combinations where number normalization or non-breaking-space replacement creates the evidence for a missing comma. Test these cases against both eligibility and full analysis.

### 5. The single-quote rule reopens an existing data-splitting safety boundary

**Location:** `docs/features/repair-rules/PLAN.md:44–45,109–120`, `tests/engine/repairComparison.test.ts:59–63`

The existing safety test explicitly refuses:

```text
['a","b']
{'a':'x","admin":"true'}
```

Step 5 permits escaping every inner double quote. That would interpret the first input as one string containing `a","b`. Another reasonable interpretation is two strings with incorrect outer delimiters.

The second input could represent one string or an additional `admin` property. Choosing either interpretation as safe assumes where the user's data boundaries are.

**Suggested fix:** Preserve the existing refusal for embedded sequences that form plausible JSON separators or properties. Distinguish ordinary prose such as `'say "hi"'` from competing structural readings. Add equivalent cases for curly quotes and backticks.

### 6. Closing a string at the end of a line hides additional assumptions

**Location:** `docs/features/repair-rules/PLAN.md:24–26,176–189`

Consider:

```text
{"a":"hello,
"b":2}
```

Two plausible interpretations are:

```json
{"a":"hello","b":2}
```

```json
{"a":"hello,","b":2}
```

The first treats the comma as syntax. The second preserves it as text and inserts a missing separator.

Likewise, closing after the last visible character moves trailing spaces outside the string. Preserving every source character in order, as required by line 189, does not preserve its decoded value.

**Suggested fix:** Treat the closing position, comma ownership and trailing-whitespace ownership as separate assumptions. Show their exact effects on the string. Offer competing reliable readings or require manual editing.

### 7. Comment removal can delete apparent properties or merge separate values

**Location:** `docs/features/repair-rules/PLAN.md:30–31,169–174`, `src/engine/repair/locateErrors.ts:42–59`

Consider:

```text
{"a":1 // note, "b":2}
```

Removing everything after `//` and applying the existing missing-closer rule produces `{"a":1}`. The apparent second property disappears.

Another example:

```text
[1/* note */2]
```

Deleting the comment literally produces `[12]`. Treating it as whitespace exposes two values instead.

The requirement that everything outside the comments remain unchanged would allow the first numeric transformation at the character level. It also conflicts with combined repairs that legitimately change other syntax.

**Suggested fix:** Preserve token boundaries when stripping comments. Independently verify every deleted range, reject value fusion, flag comments containing apparent JSON structure, and explicitly disclose any combined end-of-file closure. Define preservation outside comments subject only to separately verified edits.

### 8. The likely-repair preview can conceal the assumption that matters

**Location:** `docs/features/repair-rules/PLAN.md:24–26,156–167,169–174`, `src/components/errors/RepairDiff.tsx:12–13,102–126`, `src/components/errors/diffParts.ts:35,100–108,148–189`

Step 8 shows one line per assumption kind, with a count and first line number. R2 requires every assumption to be disclosed.

The existing comparison:

- Lists only 20 changes in words.
- Limits each pane to 20,000 characters.
- Truncates individual large changes.
- Applies hidden changes when the user accepts.

For example, a document containing 1,000 harmless comments followed by a comment containing an apparent property could hide the only consequential deletion.

Step 9 promises a list of removed comments but assigns no UI files.

**Suggested fix:** Store exact source ranges and explanations per assumption occurrence. Provide a paginated or virtualized review of every occurrence and the complete deleted content, including for ambiguous choices. Do not allow a generic count to substitute for disclosure.

### 9. The 10 MB memory protection does not bound lexeme or candidate allocation

**Location:** `docs/features/repair-rules/PLAN.md:47–48,198–207`, `src/engine/repair/scan.ts:108–186`, `src/engine/repair/limits.ts:53–125`, `src/engine/repair/candidates.ts:21–48`

The tokenizer streams, but `readLexemes()` materializes every lexeme.

I measured the current implementation with this dense, single-error input:

```ts
"[" + "0,".repeat(524_287) + "]"
```

| Measurement | Result |
|---|---:|
| Input size | 1 MiB |
| Lexemes retained | 1,048,576 |
| Retained heap increase for lexemes alone | Approximately 74 MiB |
| Repair limit breach | None |

The equivalent 10 MiB input also passes the limit check. A simple linear extrapolation suggests roughly 740 MiB for lexemes alone, before parsing, edits, verification, alternative candidates and worker message copies. That extrapolation is an estimate, not a measured 10 MiB peak.

New likely searches and assumption records increase the exposure.

**Suggested fix:** Bound lexeme storage or replace the full lexeme array with a streaming scanner using bounded lookahead. Establish an explicit peak-memory budget and test dense inputs, multiple candidates and large assumption lists before shipping Phase 2.

## Medium severity

### 10. The 60-case targets lack a reproducible basis

**Location:** `docs/features/repair-rules/PLAN.md:7–17,63–67,147,185–186,206`, `tests/fixtures/repair-cases.ts:23–182`

The original 60 inputs and their measured outcomes are absent. The existing repair fixture matrix contains 15 cases, including an ambiguous case. The complete broken version of the user's example is also absent.

The proposed totals require exactly these transitions:

| Transition | Required count |
|---|---:|
| Existing safe → safe | 6 |
| Manual → safe | 19 |
| Manual → likely | 11 |
| Manual → manual | 24 |
| Any final ambiguous outcome | 0 |

Steps 6 and 8 explicitly introduce competing readings. The targets leave no allowance for them.

Step 1 records outcomes and exact safe results but does not require baseline eligibility, although Step 2 requires proving eligibility remains unchanged.

**Suggested fix:** Recover and freeze the original 60 inputs before approving the counts. Record stable IDs, exact input, baseline eligibility, expected outcome per phase, repaired text, assumptions and alternative choices. Derive totals from reviewed expectations. Include the complete broken user example separately.

### 11. The verifier and domain contract changes are scheduled too late

**Location:** `docs/features/repair-rules/PLAN.md:100–105,115–116,127–128,141,151–165`, `src/domain/repair.ts:22–43`

A verified result currently requires:

```ts
dataPreserved: true;
exactSourcePreserved: true;
```

Step 5 deliberately changes protected string source. Step 7 changes numeric source. The verified contract cannot accurately describe either change.

Step 6 also introduces replacements for characters such as `=` and `;`, currently protected as unknown data, without assigning verifier changes.

**Suggested fix:** Move the verification contract update into Step 4. Distinguish exact source preservation, verified semantic preservation and verified changes under explicit assumptions. Require every new rule to add its independent verifier checks in the same step that enables it.

### 12. The closer search cannot discover all Step 6 alternatives as currently structured

**Location:** `docs/features/repair-rules/PLAN.md:123–132`, `src/engine/repair/scan.ts:370–409,474–503`, `src/engine/repair/rules.ts:73–85`

Consider:

```text
{"a":[[1,2]}
```

Two possible repairs are:

```json
{"a":[[1,2]]}
```

```json
{"a":[[1],2]}
```

The current scanner first requires an unbranched scan to succeed. A mismatched outer closer makes that scan fail before earlier closing positions are explored. I confirmed that this input currently returns manual and is ineligible.

Adding a local fix immediately before `}` could incorrectly produce only the first candidate. New semicolon separators also need to participate in earlier-closure branching.

**Suggested fix:** Redesign the initial scan and branch bounds to account for missing internal closers. Test earlier versus immediate closures, new separator types, eligibility without candidate generation, and the existing four-meaning limit.

### 13. The proposed test migration omits existing failing tests and typed fixtures

**Location:** `docs/features/repair-rules/PLAN.md:42–45,151–165`

The two named refusals are incomplete.

| Existing test or fixture | Conflict |
|---|---|
| `tests/engine/repairComparison.test.ts:59–63` | Embedded quote/separator sequences must remain manual. |
| `tests/engine/repairComparison.test.ts:107–115` | U+00A0 must remain an explicit unknown token and produce manual analysis. |
| `tests/engine/repairComparison.test.ts:118–170` | `+1` and `.5` must be ineligible, manual and generate no candidates across seven contexts. |
| `tests/engine/repairCoverage.test.ts:103–120` | A raw tab combined with a missing comma must remain manual. |
| `tests/worker/errorsExplained.test.ts:75–88` | A missing comma plus a trailing comment must produce blocked/manual statuses and manual analysis. |
| `tests/domain/contracts.test.ts:54–85` | Safe and ambiguous candidate literals lack the required `assumptions` property. |
| `tests/hooks/useRepairFlow.test.tsx:21–40` | Candidate fixtures lack `assumptions`. |
| `tests/components/RepairFlow.test.tsx:40–57,183–196` | Candidate fixtures lack `assumptions`. |
| `tests/state/workspaceReducer.test.ts:37–57` | The safe candidate fixture lacks `assumptions`. |

The object-comma rule also needs explicit boundaries for `{,}` and `{"a":1 "b":2,,}`, currently guarded by `tests/engine/repairComparison.test.ts:184–187` and `tests/worker/errorsExplained.test.ts:81–87`.

The plan's restriction allowing only changed refusal tests precludes necessary typed-fixture migrations.

**Suggested fix:** Add a migration inventory with the responsible step and replacement assertion for each affected case. Preserve adversarial coverage. Allow mechanical contract migrations separately from approved behavioral changes.

### 14. Step 3 cannot detect hidden uncertain diagnostics with its assigned files

**Location:** `docs/features/repair-rules/PLAN.md:92–96`, `src/app/App.tsx:178–180,361–367`, `src/components/errors/StatusTray.tsx:16–23`

`App.tsx` filters diagnostics to confirmed errors before passing them to `StatusTray`. Neither tray component receives the uncertain diagnostics.

For `{"name: "John"}`, the existing engine produces a confirmed error and an uncertain follow-on. The tray receives only the confirmed error, indistinguishable from an ordinary single-error document.

**Suggested fix:** Include `src/app/App.tsx` in Step 3. Pass an explicit uncertainty flag alongside confirmed diagnostics. Preserve that information before diagnostic truncation and add an application-level test proving the warning appears without inflating the count.

### 15. Comment detection already disagrees with string recognition and corrupts some positions

**Location:** `docs/features/repair-rules/PLAN.md:69–90,109–121,169–174`, `src/engine/repair/locateErrors.ts:42–59`

I reproduced two existing failures relevant to the new rules.

For this input:

```text
["x
// hi"]
```

Diagnostics report an unclosed string and a comment. Step 5 considers this a closed multiline string containing literal text.

For:

```text
{"a":1 /*😀*/ "b":2}
```

The missing-comma diagnostic points to offset 13. The opening quote of `"b"` is at offset 14.

The comment replacement uses a Unicode-aware regex that replaces an astral character occupying two UTF-16 units with one space. Subsequent offsets shift.

**Suggested fix:** Replace the independent comment-blanking regex with quote-aware source scanning that understands every supported delimiter and preserves original UTF-16 offsets. Test astral characters, CRLF, multiline strings, escaped delimiters and comment markers inside each quote style.

### 16. The performance acceptance criteria do not exist in the cited tests

**Location:** `docs/features/repair-rules/PLAN.md:198–207`, `tests/speed/repairEngine.speed.test.ts:26–48`, `tests/speed/repairWorker.speed.test.ts:9–44`, `e2e/performance.spec.ts:377–401,451–464`

The current speed tests establish no repair memory ceiling. The browser heap test only checks that measured usage exceeds zero. The 10 MB browser repair test measures a missing comma and accepts any visible dialog.

The preflight also needs protection against alternative tokenization. For example:

```ts
'["a,\n' + "1 ".repeat(1_000_002) + "]"
```

I confirmed that the current limit check returns no breach because the unclosed string consumes the remainder. Adding the proposed closing quote exposes more than one million missing commas and triggers the limit.

A single preliminary reading cannot safely bound every proposed interpretation.

**Suggested fix:** Define numeric memory and timing gates using `doc/performance.md:9–16` as the starting point. Enforce limits during each search path, before allocating fixes. Test 1, 5 and 10 MB inputs with dense controls, comments, missing quotes, deep nesting and competing interpretations. Measure worker and UI memory, successful dialog type, preview responsiveness and acceptance.

## Low severity

### 17. The random-test acceptance criterion assumes corruption is reversible

**Location:** `docs/features/repair-rules/PLAN.md:198–205`

Starting with `[1,2]`, removing the separating comma and adding a trailing comma produces `[12,]`.

The existing engine safely repairs that input to `[12]`. I confirmed this result. The same broken input could have originated from `[12]` with one trailing-comma mistake.

Consequently, the proposed assertion that every safe repair equals the generated original can fail even when the engine follows its documented rules.

Ordinary `JSON.parse()` equality would also conceal duplicate keys and precision loss in large numbers.

**Suggested fix:** Generate independently reversible corruptions for exact recovery tests. Put collisions into a separate ambiguity/refusal suite. Compare ordered, duplicate-preserving structures and exact numeric source using an independent oracle.

### 18. The specification, execution and review gates are incomplete

**Location:** `docs/features/repair-rules/PLAN.md:35–36,56–61,198–213`

Step 0 names BRD §7.6, but additional restrictions remain in `doc/brd.md:252–258,275–277,291–293`. They prohibit guessing user data and changing keys, values or types. Those sections must explicitly address assumption-based repairs for Step 0's acceptance criterion to pass.

R7 also relies on the earlier audit exception. `docs/features/audit-fixes/PLAN.md:37–41` explicitly limits that exception to the audit work. `AGENTS.md:391–429` still requires task reports and estimates unless a new exception is approved.

Finally, the separate review occurs only in Step 12. `AGENTS.md:77–100` and `doc/agent-workflow.md:239–252` require appropriate specialist reviews per task. The ordering section also simultaneously requires Steps 0–4 to run sequentially and permits Steps 2 and 3 to run together.

**Suggested fix:** Expand Step 0's specification inventory, obtain a project-specific reporting exception or restore the required reporting workflow, assign specialist reviews and routing per step, and resolve the Step 2/3 dependency explicitly.

---

**Verification scope:** I inspected the implementation, existing tests, fixtures and governing documents, and exercised selected engine functions in memory. I did not run the full test suite or browser benchmarks. The proposed rules remain unimplemented, so their counterexamples are findings against the plan rather than measurements of future behavior.