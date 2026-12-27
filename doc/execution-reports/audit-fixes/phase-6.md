# Audit fixes, phase 6 execution report: draft-04, review and review fixes

Plan: `docs/features/audit-fixes/PLAN.md`. This work came after step 20 and has no plan steps. It follows
decision D6. The user chose Claude only, so no Codex run is part of it. Reasoning level, usage and cost are
`Unavailable` where the runner does not report them.

## Draft-04

| Work | Role | Commit | Model | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| Schema check accepts draft-04 (`ajv-draft-04`) | Main session | a6b5afb | claude-sonnet-5-6 | accepted | Unavailable: session total is not split |

## Review of the branch at a6b5afb

| Area | Role | Run id | Model | Result | Usage |
| --- | --- | --- | --- | --- | --- |
| Repair and conversion | Claude reviewer | a2bc45699451aa6bb | claude-sonnet-5-6 | 5 findings | 139194 subagent tokens |
| State, worker, schema | Claude reviewer | a64e09d797120613d | claude-sonnet-5-6 | 6 findings | 130117 subagent tokens |
| UI and accessibility | Claude reviewer | a9de1ea08a6b73534 | claude-sonnet-5-6 | 8 findings | 156384 subagent tokens |
| The 47 issue claims | Claude reviewer | a0ea1ad5f3e1ef8f9 | claude-sonnet-5-6 | no defect; stopped once on a usage limit, then resumed | 243744 subagent tokens |

The main session reproduced the high findings before the fixes, except the loss of last rows in very large
Tree and Object views. The user approved fixing all findings.

## Fixes

| Area | Role | Run id | Model | Agent commit | Commit on branch | Result | Retries | Usage |
| --- | --- | --- | --- | --- | --- | --- | ---: | --- |
| Layout and accessibility | Claude agent | a28afa01236374dc9 | claude-sonnet-5-6 | f0089d1 | 6a3310d | accepted; open Convert menu left over | 0 | 134269 subagent tokens |
| Tree and Object views | Claude agent | add6e884712d3cd98 | claude-sonnet-5-6 | fb4bfd1 | 1a0d92f | accepted | 0 | 123014 subagent tokens |
| Schema check | Claude agent | a1899b50804d920c0 | claude-sonnet-5-6 | 8a7d7b9 | 25354ec | accepted | 0 | 134706 subagent tokens |
| Conversion and engine | Claude agent | acd2ee8cc38ac36c5 | claude-sonnet-5-6 | b1b18e6 | 185736e | accepted; 10 MB memory left over | 0 | 190079 subagent tokens |
| Repair memory use | Main session | main session | claude-sonnet-5-6 | | e41867a | accepted | 0 | Unavailable: session total is not split |
| Open Convert menu | Main session | main session | claude-sonnet-5-6 | | ee7a778 | accepted | 0 | Unavailable: session total is not split |

Memory on a 10 MB list with one error, measured in Node before and after e41867a: repair analysis 3.5 GB to
1.0 GB, error list 1.8 GB to 1.0 GB. Time stayed about the same (analysis about 9 seconds).

## Totals

- Agent runs: 8 (4 reviewers, 4 fix agents), plus the main session.
- Subagent tokens: 1251507, from the last report of each run. Main session usage: Unavailable.
- Final checks on ee7a778: 1279 unit tests and 94 browser tests (installed Chrome) passed. Lint, format,
  architecture, typecheck, build and `docker compose config` pass.

## Not verified

- No independent review of the six fix commits (6a3310d to ee7a778).
- `npx playwright test` with the default config fails here, because Playwright's Chromium is not installed.
- No screen reader, real phone or non-Chrome browser test.
- Speed tests depend on machine load. Two were slightly over their limits in one busy run and passed later.
- The schema fix changes Ajv internals (`src/worker/schemaValidator.ts`). Recheck it on an Ajv upgrade.
