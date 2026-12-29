/**
 * Validates and analyses one input at three sizes as the worker does, and prints the
 * milliseconds. `repairRules.speed.test.ts` starts it once for each input: the code
 * is then built as for the browser, and no other test has touched its memory.
 */
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { SPEED_INPUTS } from "../fixtures/ruleInputs";

const MIB = 1024 * 1024;
const input = SPEED_INPUTS[process.argv[2] ?? ""];
if (input === undefined) throw new Error("no such input");

const results = [1, 5, 10].map((size) => {
  const created = input.create(size * MIB);
  // One flat string, as the worker receives it.
  const encoding = /[^\0-\xff]/u.test(created) ? "utf16le" : "latin1";
  const text = Buffer.from(created, encoding).toString(encoding);

  const start = performance.now();
  const { response: check, state } = handleWorkerRequest(createInitialWorkerState(), {
    id: "validate",
    kind: "set-source",
    source: { revision: 1, text },
  });
  const middle = performance.now();
  const { response } = handleWorkerRequest(state, {
    id: "analyze",
    kind: "analyze-repair",
    revision: 1,
  });
  const end = performance.now();

  if (check.kind !== "source-validated") throw new Error(check.kind);
  if (response.kind !== "repair-analysis-complete") throw new Error(response.kind);
  return {
    analysis: Math.round(end - middle),
    outcome: check.diagnostics.length === 0 ? "valid" : response.analysis.kind,
    size,
    validation: Math.round(middle - start),
  };
});

console.log(JSON.stringify(results));
