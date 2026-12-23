# Audit fixes, phase 2 execution report

Plan: `docs/features/audit-fixes/PLAN.md`. This report follows decision D6. The user chose Claude agents
only, so no Codex run implements this phase. Usage is `Unavailable` where the runner does not report it.

| Step | Role | Run id | Model | Reasoning | Result | Retries | Usage |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| 9 | Claude agent (implemented), main session checked | a0bb10c90eae29633 | claude-sonnet-5-6 | Unavailable | accepted | 0 | 205449 subagent tokens |
| 10 | Claude agent (implemented), main session checked | a69edd32f54a09799 | claude-sonnet-5-6 | Unavailable | accepted | 0 | 154719 subagent tokens |
| 11 | Claude agent (implemented), main session checked | a6029451f3265b527 | claude-sonnet-5-6 | Unavailable | corrected: 3 uncaught test errors | 0 | 185654 subagent tokens |
| 11 | Main session: test stub for the uncaught errors | main session | claude-sonnet-5-6 | medium | accepted | 0 | Unavailable: session total is not split by step |
| 11 | Same agent, follow-up: large result froze the page | a6029451f3265b527 | claude-sonnet-5-6 | Unavailable | accepted | 0 | 195246 subagent tokens reported; may include the first run |
| check | Main session: Chrome check of `npm run dev` | main session | claude-sonnet-5-6 | medium | accepted | 0 | Unavailable: session total is not split by step |

## Totals

- Runs: 3 agents, 4 agent runs, plus the main session.
- Subagent tokens: 545822 for the first run of each agent, plus 195246 reported for the follow-up.
- Final checks: 859 unit tests and 51 browser tests passed. Lint, format, architecture, typecheck, build pass.
- Timing tests depend on machine load. At load average 16 to 35 (another program), the 10 MB Beautify unit
  test took 5185 ms and 6906 ms against a 5000 ms limit. It passed on a later run.
- In the Chrome check on the development server under the same load, one 10 MB upload caused a 710 ms long
  task. The budget is 500 ms. The browser tests run the production build and stayed within budget.
