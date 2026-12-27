// @vitest-environment node
/** Memory limits: run alone, after the other tests. */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readLexemes } from "../../src/engine/repair/scan";
import { iterateRepairTokens } from "../../src/engine/repair/tokenizer";
import { manyValues, type MemoryInputName } from "../fixtures/memoryInputs";

const MIB = 1024 * 1024;
const runFile = promisify(execFile);

describe("the scan data of ten million values and characters", () => {
  it("needs less than 120 MiB", () => {
    setFlagsFromString("--expose-gc");
    const collectGarbage = runInNewContext("gc") as () => void;
    const usedMemory = (): number => {
      collectGarbage();
      const { arrayBuffers, heapUsed } = process.memoryUsage();
      return (heapUsed + arrayBuffers) / MIB;
    };
    const input = manyValues();
    // Reading it once makes one flat string of it.
    expect(input.charCodeAt(1)).toBe(48);

    const before = usedMemory();
    const lexemes = readLexemes(input, iterateRepairTokens(input));
    const scanData = usedMemory() - before;

    console.log(`Scan data of 10 MB: ${scanData.toFixed(0)} MiB`);
    expect(lexemes).toHaveLength(input.length);
    expect(scanData).toBeLessThan(120);
  }, 60_000);
});

/**
 * MiB, as recorded in `doc/performance.md` with steps 4a and 9 of the repair rules.
 * Measured with Node 26 only. Another version may need its own values.
 */
const RECORDED_PEAKS = {
  "four choices": { outcome: "ambiguous", peak: 575 },
  "many assumptions": { outcome: "likely", peak: 540 },
  "many changes": { outcome: "safe", peak: 414 },
  "many values": { outcome: "safe", peak: 524 },
  "one long text": { outcome: "safe", peak: 149 },
} satisfies Readonly<Record<MemoryInputName, unknown>>;

describe("the highest memory of the worker at 10 MB", () => {
  const outDir = mkdtempSync(join(tmpdir(), "rectifier-memory-"));

  beforeAll(async () => {
    await build({
      build: { outDir, ssr: "tests/speed/measureWorkerMemory.ts" },
      configFile: false,
      logLevel: "error",
      ssr: { noExternal: true },
    });
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { force: true, recursive: true });
  });

  // Each has its own process, and its garbage collector does not follow the
  // clock, so that they can run side by side.
  it.concurrent.each(
    Object.entries(RECORDED_PEAKS).map(([name, recorded]) => ({ name, ...recorded })),
  )(
    "stays within 10% of the recorded peak: $name",
    async ({ name, outcome, peak }) => {
      const { stdout } = await runFile(process.execPath, [
        "--predictable",
        "--predictable-gc-schedule",
        join(outDir, "measureWorkerMemory.js"),
        name,
      ]);
      const measured = JSON.parse(stdout) as {
        readonly analysis: number;
        readonly outcome: string;
        readonly validation: number;
      };

      console.log(
        `10 MB, ${name}: ${String(measured.validation)} MiB after validation, ${String(measured.analysis)} MiB after analysis`,
      );
      expect(measured.outcome).toBe(outcome);
      expect(measured.analysis).toBeLessThanOrEqual(peak * 1.1);
    },
    60_000,
  );
});
