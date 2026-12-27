/**
 * Validates and analyses one input as the worker does, and prints the highest
 * memory of the process in MiB after each. `workerMemory.speed.test.ts` starts
 * it once for each input, because a process never forgets its highest value.
 */
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { packResponse } from "../../src/lib/packedResponse";
import { MEMORY_INPUTS, type MemoryInputName } from "../fixtures/memoryInputs";

const highestMemory = (): number => Math.round(process.resourceUsage().maxRSS / 1024);

const createInput = MEMORY_INPUTS[process.argv[2] as MemoryInputName];
// One flat string, as the worker receives it.
const text = Buffer.from(createInput(), "latin1").toString("latin1");

const { state } = handleWorkerRequest(createInitialWorkerState(), {
  id: "validate",
  kind: "set-source",
  source: { revision: 1, text },
});
const validation = highestMemory();

const { response } = handleWorkerRequest(state, {
  id: "analyze",
  kind: "analyze-repair",
  revision: 1,
});
const { message, transfer } = packResponse(response);
const outcome =
  response.kind === "repair-analysis-complete" ? response.analysis.kind : response.kind;

const analysis = highestMemory();
// The message is still in use here, as when the worker posts it.
if (message.id !== response.id || transfer.length > 100) throw new Error("message");

console.log(JSON.stringify({ analysis, outcome, validation }));
