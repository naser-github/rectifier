// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { WorkerResponse } from "../../src/domain/workerProtocol";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { packResponse, unpackResponse } from "../../src/lib/packedResponse";

const analysisOf = (input: string): WorkerResponse => ({
  analysis: analyzeJsonRepair(input),
  id: "job-1",
  kind: "repair-analysis-complete",
  revision: 3,
});

/** As the browser moves it to the other thread. */
const send = (response: WorkerResponse): Promise<WorkerResponse> => {
  const { message, transfer } = packResponse(response);
  return new Promise((resolve) => {
    unpackResponse(structuredClone(message, { transfer }), resolve);
  });
};

describe("a repair on its way to the page", () => {
  it.each([
    ["safe", "{'a':1, b:.5,}"],
    ["safe", "[1"],
    ["likely", '{"a":True /* x */ "b":None}'],
    ["ambiguous", '"a" True'],
    ["ambiguous", "[None 1 [1,2,3]"],
    ["manual", "[1,,2]"],
  ])("arrives as it was sent: %s %j", async (kind, input) => {
    const response = analysisOf(input);

    expect(response).toMatchObject({ analysis: { kind } });
    expect(await send(response)).toEqual(response);
  });

  it("leaves every other answer as it is", async () => {
    const response: WorkerResponse = { id: "1", kind: "failed", message: "No." };
    expect(await send(response)).toEqual(response);
  });

  it("hands a small answer over at once, and a large one after other work", async () => {
    const response = analysisOf("[1 2]");
    if (response.kind !== "repair-analysis-complete") throw new Error(response.kind);
    if (response.analysis.kind !== "safe") throw new Error(response.analysis.kind);
    const { candidate } = response.analysis;
    // Not a real repair, but as large as one.
    const edits = Array.from({ length: 250_000 }, () => candidate.edits).flat();
    const large: WorkerResponse = {
      ...response,
      analysis: { candidate: { ...candidate, edits }, kind: "safe" },
    };

    const order: string[] = [];
    const take = async (name: string, taken: WorkerResponse): Promise<void> => {
      const sent = send(taken).then(() => order.push(name));
      await Promise.resolve();
      await Promise.resolve();
      order.push(`other work behind ${name}`);
      await sent;
    };
    await take("small", response);
    await take("large", large);
    expect(order).toEqual([
      "small",
      "other work behind small",
      "other work behind large",
      "large",
    ]);
  });

  it("needs no object for each edit and each assumption", () => {
    const { message, transfer } = packResponse(
      analysisOf(`[${"None/* x */,".repeat(5_000)}1]`),
    );
    const rows = transfer.reduce((sum, { byteLength }) => sum + byteLength, 0);

    expect(rows).toBe(10_000 * 4 * (4 + 3));
    if (message.kind !== "packed-analysis") throw new Error(message.kind);
    const { candidates, tables } = message;
    // Without the text of the result, little is left to copy.
    const rest = candidates.map((candidate) => ({
      ...candidate,
      assumptionRows: [],
      editRows: [],
      repairedText: "",
    }));
    expect(JSON.stringify([tables, rest]).length).toBeLessThan(1_000);
  });

  it("shares what the choices have in common, as before", async () => {
    const sent = await send(analysisOf("[None 1 1 1 [1,2,3]"));

    if (sent.kind !== "repair-analysis-complete") throw new Error(sent.kind);
    if (sent.analysis.kind !== "ambiguous") throw new Error(sent.analysis.kind);
    const [first, ...others] = sent.analysis.choices;
    expect(others.length).toBeGreaterThan(0);
    for (const { assumptions, edits } of others) {
      expect(assumptions[0]).toBe(first?.assumptions[0]);
      // The word and the four commas in front of the inner list.
      for (let index = 0; index < 5; index += 1) {
        expect(edits[index]).toBe(first?.edits[index]);
      }
      expect(edits).not.toEqual(first?.edits);
    }
  });
});
