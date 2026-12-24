# Audit fixes, phase 4 execution report

Plan: `docs/features/audit-fixes/PLAN.md`. This report follows decision D6. The user chose Claude agents
only, so no Codex run implements this phase. Usage is `Unavailable` where the runner does not report it.

| Step | Role | Run id | Model | Reasoning | Result | Retries | Usage |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| 15 | Claude agent (implemented), main session checked | a898d0df012adf2b4 | claude-sonnet-5-6 | Unavailable | accepted | 0 | 131169 subagent tokens |
| 16 | Claude agent (implemented), main session checked | a6df68b5b6c7d1fa8 | claude-sonnet-5-6 | Unavailable | accepted | 0 | 160955 subagent tokens |

## Totals

- Runs: 2 agent runs plus the main session.
- Subagent tokens: 292124. Main session usage: Unavailable.
- Final checks: 1078 of 1078 unit tests passed. Lint, format, architecture, typecheck, build and
  `docker compose config` pass. 61 of 63 browser tests passed in the full run at load average 24. The two
  failures were speed limits (527 ms against 500, 278 ms against 250). Both passed when run alone, twice
  each. No limit was changed.
- No manual check on the development server in this phase.

## Open items for later steps

- Ajv applies keywords next to `$ref` under draft-07, which ignores them. Untested.
- Ajv may honour the OpenAPI `nullable` keyword. Untested.
- `fast-xml-parser` and `jsonc-parser` are no longer imported by `src` (step 20).
