/** The likely level of the engine, with rules that are made up for this test. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RepairAnalysisResult } from "../../src/domain/repair";
import {
  analyzeJsonRepair,
  classifyRepairEligibility,
} from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import type { LikelyReading } from "../../src/engine/repair/likelyReadings";
import { assume, change, findMadeUpReadings } from "../fixtures/madeUpLikelyRules";

const rules = vi.hoisted((): { find: (input: string) => readonly LikelyReading[] } => ({
  find: () => [],
}));

vi.mock("../../src/engine/repair/assumptionChecks", async () => {
  const { MADE_UP_CHECKS } = await import("../fixtures/madeUpLikelyRules");
  return { ASSUMPTION_CHECKS: MADE_UP_CHECKS };
});
vi.mock("../../src/engine/repair/likelyReadings", () => ({
  findLikelyReadings: (input: string) => rules.find(input),
}));

beforeEach(() => {
  rules.find = findMadeUpReadings;
});

const isEnabled = (input: string): boolean =>
  classifyRepairEligibility({ diagnosticCode: "json.missing-comma", input }).isEligible;

const likely = (analysis: RepairAnalysisResult) => {
  if (analysis.kind !== "likely") throw new Error(analysis.kind);
  return analysis.candidate;
};

describe("a single repair that rests on assumptions", () => {
  it.each([
    ["only an assumption", "[True]", "[true]", 1],
    ["a safe repair in front of it", '{"a" True}', '{"a": true}', 1],
    ["a safe repair behind it", "{'a':None,}", '{"a":null}', 1],
    ["a comma at the end of an assumed text", '["a\n2]', '["a",\n2]', 1],
    ["a comma in front of a comment", "[1/* x */2]", "[1, 2]", 1],
    [
      "several assumptions and repairs",
      '{"a":True /* x */ "b":["c\n"d\n]}',
      '{"a":true,   "b":["c",\n"d"\n]}',
      4,
    ],
  ])("is likely: %s", (_name, input, repaired, count) => {
    const candidate = likely(analyzeJsonRepair(input));

    expect(candidate.repairedText).toBe(repaired);
    expect(candidate.assumptions).toHaveLength(count);
    expect(candidate.verification).toEqual({
      dataPreserved: false,
      preservation: "with-assumptions",
      result: "verified",
    });
    expect(candidate.summary).toMatch(/right only if/u);
    expect(isEnabled(input)).toBe(true);
  });

  it("keeps the warning about a cut file", () => {
    expect(likely(analyzeJsonRepair("[True")).warning).toBe("cut-file");
  });

  it("is manual when the rest cannot be repaired", () => {
    expect(analyzeJsonRepair("[True,,1]").kind).toBe("manual");
    expect(isEnabled("[True,,1]")).toBe(false);
  });

  it("is manual when the verifier does not accept the assumption", () => {
    rules.find = () => [
      {
        assumptions: [assume("comment", 1, 5)],
        edits: [change(1, 5, " ", "comment")],
        label: "Remove the word",
      },
    ];
    expect(analyzeJsonRepair("[True]").kind).toBe("manual");
  });

  it("classifies without a candidate", () => {
    const generate = vi.spyOn(candidates, "generateVerifiedRepairCandidates");
    expect(isEnabled("[True]")).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    generate.mockRestore();
  });

  it("does not repair more than the limit in the second reading", () => {
    rules.find = () => [
      {
        assumptions: [assume("missing-line-quote", 1, 4)],
        edits: [change(4, 4, '"', "missing-line-quote")],
        label: "End the text",
      },
    ];
    // Before the text ends, all of the zeros belong to it.
    const input = `["a,\n${"0 ".repeat(1_000_002)}0]`;
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(isEnabled(input)).toBe(false);
  });
});

describe("the limit of changes", () => {
  it("also holds when the assumptions alone make the input valid", () => {
    const input = `[${"True,".repeat(1_000_001)}1]`;
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(isEnabled(input)).toBe(false);
  }, 60_000);
});

describe("an input that a safe rule and a likely rule fit", () => {
  const input = '["a" 2]';

  const readAs = (...readings: readonly LikelyReading[]) => {
    rules.find = () => readings;
    return analyzeJsonRepair(input);
  };
  const other = (written: string, label: string): LikelyReading => ({
    assumptions: [assume("python-word", 5, 6)],
    edits: [change(5, 6, written, "python-word")],
    label,
  });

  it("is safe when no likely rule fits", () => {
    expect(readAs().kind).toBe("safe");
  });

  it("gives choices when the meanings differ", () => {
    // The name is "a: ", or it is "a" and " 1" is a text without its end.
    const text = '{"a: " 1,\n"b":2}';
    rules.find = () => [];
    expect(analyzeJsonRepair(text).kind).toBe("safe");

    rules.find = () => [
      {
        assumptions: [
          assume("missing-name-quote", 1, 3),
          assume("missing-line-quote", 5, 8),
        ],
        edits: [
          change(3, 3, '"', "missing-name-quote"),
          change(8, 8, '"', "missing-line-quote"),
        ],
        label: 'Read " 1" as text',
      },
    ];
    const analysis = analyzeJsonRepair(text);

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(
      analysis.choices.map(({ assumptions, repairedText, summary, verification }) => [
        repairedText,
        assumptions.length,
        verification.dataPreserved,
        summary,
      ]),
    ).toEqual([
      ['{"a: ": 1,\n"b":2}', 0, true, expect.stringMatching(/missing colon/u)],
      ['{"a": " 1",\n"b":2}', 2, false, 'Read " 1" as text'],
    ]);
    expect(analysis.manualGuidance).not.toMatch(/preserves the same data tokens/u);
  });

  it("is not safe any more when another meaning fails its check", () => {
    // "2" is no Python word, so the verifier rejects it. The meaning still counts.
    expect(readAs(other("true", 'Read "2" as true')).kind).toBe("manual");
  });

  it("stays safe when the likely reading has the same meaning", () => {
    rules.find = () => [
      {
        assumptions: [assume("comment", 4, 5)],
        edits: [change(4, 5, "  ", "comment")],
        label: "Another space",
      },
    ];
    expect(analyzeJsonRepair(input).kind).toBe("safe");
  });
});

describe("choices with assumptions", () => {
  const input = '["a\nb" 2]';
  const joined: LikelyReading = {
    assumptions: [assume("line-break-in-text", 1, 6)],
    edits: [change(3, 4, "\\n", "line-break-in-text")],
    label: "Read two lines as one text",
  };

  /** The first text of the input holds a line break. */
  const readLineBreak = (input: string): readonly LikelyReading[] => {
    const at = input.indexOf("\n");
    return [
      {
        assumptions: [
          assume("line-break-in-text", input.indexOf('"'), input.indexOf('"', at) + 1),
        ],
        edits: [change(at, at + 1, "\\n", "line-break-in-text")],
        label: "Read two lines as one text",
      },
    ];
  };

  it("offers each place of a missing closer, with places of the original", () => {
    rules.find = readLineBreak;
    const analysis = analyzeJsonRepair('["two\nlines",[1,2]');

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(analysis.choices.map(({ repairedText }) => repairedText)).toEqual([
      '["two\\nlines",[1,2]]',
      '["two\\nlines",[1],2]',
    ]);
    // In the assumed text it is line 1, column 17.
    expect(analysis.choices[1]?.summary).toContain("line 2, column 10");
    expect(analysis.choices.every(({ assumptions }) => assumptions.length === 1)).toBe(
      true,
    );
    expect(new Set(analysis.choices.map(({ id }) => id)).size).toBe(2);
    expect(analysis.manualGuidance).not.toMatch(/preserves the same data tokens/u);
  });

  it("shares the changes that all choices have", () => {
    rules.find = readLineBreak;
    const analysis = analyzeJsonRepair('["\n" 1 1 1 1 [1,2,3]');
    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    const [first, ...others] = analysis.choices.map(({ edits }) => edits);

    // The line break and the five commas in front of the inner list.
    expect(others.length).toBeGreaterThan(0);
    for (const edits of others) {
      for (let index = 0; index < 6; index += 1) {
        expect(edits[index]).toBe(first?.[index]);
      }
    }
  });

  it("is likely when only one reading fits", () => {
    rules.find = () => [joined];
    expect(likely(analyzeJsonRepair(input)).repairedText).toBe('["a\\nb", 2]');
  });

  it("does not offer more than four meanings", () => {
    rules.find = () =>
      Array.from({ length: 5 }, () => ({ ...joined })).map((reading, index) => ({
        ...reading,
        edits: [change(3, 4, `\\n${"x".repeat(index)}`, "line-break-in-text")],
      }));
    expect(analyzeJsonRepair(input).kind).toBe("manual");
  });
});
