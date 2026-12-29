// @vitest-environment node
/** Speed limits: run alone, after the other tests. */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SPEED_INPUTS } from "../fixtures/ruleInputs";

const runFile = promisify(execFile);

/** The limits of `doc/performance.md`, in milliseconds. */
const VALIDATION_LIMIT = 5_000;
const ANALYSIS_LIMIT = 10_000;

describe("every repair rule at 1, 5 and 10 MB in the worker", () => {
  const outDir = mkdtempSync(join(tmpdir(), "rectifier-speed-"));

  beforeAll(async () => {
    await build({
      build: { outDir, ssr: "tests/speed/measureWorkerSpeed.ts" },
      configFile: false,
      logLevel: "error",
      ssr: { noExternal: true },
    });
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { force: true, recursive: true });
  });

  it.each(Object.entries(SPEED_INPUTS))(
    "stays within the limits: %s",
    async (name, { outcome }) => {
      const { stdout } = await runFile(process.execPath, [
        join(outDir, "measureWorkerSpeed.js"),
        name,
      ]);
      const results = JSON.parse(stdout) as readonly {
        readonly analysis: number;
        readonly outcome: string;
        readonly size: number;
        readonly validation: number;
      }[];

      const times = results.map(
        ({ analysis, size, validation }) =>
          `${String(size)} MB ${String(validation)} / ${String(analysis)} ms`,
      );
      console.log(`${name}: ${times.join(", ")} (validation / analysis)`);
      expect(results.map((result) => result.size)).toEqual([1, 5, 10]);
      for (const result of results) {
        expect(result.outcome).toBe(outcome);
        expect(result.validation).toBeLessThanOrEqual(VALIDATION_LIMIT);
        expect(result.analysis).toBeLessThanOrEqual(ANALYSIS_LIMIT);
      }
    },
    90_000,
  );
});
