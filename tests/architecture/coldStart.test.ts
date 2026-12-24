// @vitest-environment node
/** The dev server does not scan the worker, so its packages must be listed. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import config from "../../vite.config";

/** Folders whose code runs in the worker. */
const WORKER_FOLDERS = ["src/worker", "src/engine"];

const packagesImportedBy = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) =>
      [
        ...readFileSync(join(folder, file), "utf8").matchAll(/ from "([^".][^"]*)"/gu),
      ].map((match) => match[1] ?? ""),
    );

describe("cold dev server start", () => {
  it("pre-bundles every package the worker imports", () => {
    const imported = [...new Set(WORKER_FOLDERS.flatMap(packagesImportedBy))].sort();

    expect(imported).toContain("ajv/dist/2020");
    expect(imported).toContain("ajv-draft-04");
    expect([...(config.optimizeDeps?.include ?? [])].sort()).toEqual(imported);
  });
});
