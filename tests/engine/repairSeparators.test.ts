/** Wrong and extra separators, and closers that are missing inside the text. */
import { describe, expect, it, vi } from "vitest";

import type { RepairAnalysisResult } from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import {
  findRepairLimitBreach,
  MAX_REPAIR_CHANGES,
} from "../../src/engine/repair/limits";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

/** What the worker tells the screen after the text changed. */
const validate = (text: string) => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "1",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  return response;
};

const textsOf = (result: RepairAnalysisResult): readonly string[] =>
  result.kind === "manual"
    ? []
    : (result.kind === "ambiguous" ? result.choices : [result.candidate]).map(
        (candidate) => candidate.repairedText,
      );

/** Every value and name as written, in order. */
const data = (text: string): readonly string[] =>
  text.match(/"[^"]*"|[^\s{}[\]:,;=>"]+/gu) ?? [];

const SAFE: readonly (readonly [input: string, repaired: string])[] = [
  // A colon
  ['{"a"=1}', '{"a":1}'],
  ['{"a"=>1}', '{"a":1}'],
  ['{"a" => {"b" = [2]}}', '{"a" : {"b" : [2]}}'],
  ['{"a"=1 "b"=2}', '{"a":1, "b":2}'],
  // A comma
  ['{"a":1;"b":2}', '{"a":1,"b":2}'],
  ["[1;2;3]", "[1,2,3]"],
  ["[[1,2];[3,4]]", "[[1,2],[3,4]]"],
  ['{"a":1,"b":[1,5];"c":3}', '{"a":1,"b":[1,5],"c":3}'],
  ['{"a"=1;"b"=>2}', '{"a":1,"b":2}'],
  // A comma too many
  ['{"a":1,,"b":2}', '{"a":1,"b":2}'],
  ['{"a":1,\n,\n"b":2}', '{"a":1,\n\n"b":2}'],
  ['{"a":1,,,}', '{"a":1}'],
  ['{"a":1 "b":2,,}', '{"a":1, "b":2}'],
  ['[{"a":[],,"b":2}]', '[{"a":[],"b":2}]'],
  ['{"a":1,,"b":2', '{"a":1,"b":2}'],
  // A closer in front of an outer one
  ['{"a":[1,2}', '{"a":[1,2]}'],
  ['[{"a":1]', '[{"a":1}]'],
  ['{"a":[1,2\n}', '{"a":[1,2]\n}'],
  ['{"a":{"b":[1,2},"c":3}', '{"a":{"b":[1,2]},"c":3}'],
  ['[{"a":{"b":1]', '[{"a":{"b":1}}]'],
  ['{"a":[{"b":[1}]}', '{"a":[{"b":[1]}]}'],
  ['{"a":[1 2}', '{"a":[1, 2]}'],
  ['{"a":[1;2}', '{"a":[1,2]}'],
];

describe.each(SAFE)("safe: %j", (input, repaired) => {
  it("has one verified repair that keeps all data", () => {
    const result = analyzeJsonRepair(input);

    expect(result.kind).toBe("safe");
    expect(textsOf(result)).toEqual([repaired]);
    expect(data(repaired)).toEqual(data(input));
  });

  it("enables the button without creating a candidate", () => {
    const generate = vi.spyOn(candidates, "generateVerifiedRepairCandidates");
    const { diagnostics, eligibility } = validate(input);

    expect(generate).not.toHaveBeenCalled();
    generate.mockRestore();
    expect(eligibility.isEligible).toBe(true);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(new Set(diagnostics.map((error) => error.repairState))).toEqual(
      new Set(["eligible"]),
    );
  });
});

describe("structure that stays manual", () => {
  it.each([
    // An item may be lost.
    "[1,,2]",
    "[1,,]",
    "[,1]",
    "{,}",
    '{,,"a":1}',
    '{"a":[1,}',
    '[{"a":1,]',
    '{"a":[1,,"b":2}',
    '{"a":[}',
    '{"a":1,',
    '{"a":1,,',
    // A closer too many, or of the wrong kind.
    '{"a":1]',
    "[1,2}",
    "[1 ,]]",
    '{"a":1}}',
    '{"a":[1,2}}',
    '{"a":[1}]',
    // The commas may belong to numbers, or the semicolons to rows.
    "[1,5;2,5]",
    "[1;2,3]",
    "[1 2;3 4]",
    "[1;2,]",
    '{"a":[1,5;2,5]}',
    // The separator does not stand between two complete properties or items.
    '{"a":==1}',
    '{"a"==1}',
    '{"a"=}',
    '{"a"=:1}',
    '{"a":=1}',
    "[1=2]",
    '"a"=1',
    "[;1]",
    "[1;]",
    "[1;;2]",
    '{"a":1;}',
    '{"a":1;,"b":2}',
    '{"a":1,;"b":2}',
    '{"a":1;"b" 2}',
    '{"a":1;2}',
    '{"a";1}',
    "1;2",
    // The last two values have two meanings, but not beside another fix.
    '{"a"=0;"b":1 2}',
  ])("%j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).eligibility.isEligible).toBe(false);
  });
});

describe("a closer that could also stand earlier", () => {
  it.each([
    ['{"a":[[1,2]}', ['{"a":[[1,2]]}', '{"a":[[1],2]}']],
    ['{"a":[[1 2]}', ['{"a":[[1, 2]]}', '{"a":[[1], 2]}']],
    ["[[1;2]", ["[[1,2]]", "[[1],2]"]],
    ['{"x":{"a":1;"b":2}', ['{"x":{"a":1,"b":2}}', '{"x":{"a":1},"b":2}']],
    ['[{"a":[1,2]', ['[{"a":[1,2]}]', '[{"a":[1]},2]']],
    // The earlier place closes objects and a list, the other one does not.
    ['{"x":[1,"b" 2}', ['{"x":[1,"b", 2]}', '{"x":[1],"b": 2}']],
    ['{"x":[[1,2],[3,4}', ['{"x":[[1,2],[3,4]]}', '{"x":[[1,2],[3],4]}']],
  ])("gives choices for %j", (input, expected) => {
    const result = analyzeJsonRepair(input);

    expect(result.kind).toBe("ambiguous");
    expect([...textsOf(result)].sort()).toEqual([...expected].sort());
    expect(validate(input).eligibility.isEligible).toBe(true);
  });

  it("finds a place behind many containers of the other kind", () => {
    const depth = 40;
    const input = `[${'{"a":'.repeat(depth)}[1,2]`;

    expect([...textsOf(analyzeJsonRepair(input))].sort()).toEqual(
      [
        `${input}${"}".repeat(depth)}]`,
        `[${'{"a":'.repeat(depth)}[1]${"}".repeat(depth)},2]`,
      ].sort(),
    );
  });

  it.each([
    // Two properties with an extra comma, or an object that ends before it.
    '{"x":{"a":1,,"b":2}',
    // [[1],2] would need both separators.
    "[5,[1;2]",
    // A list of three, or the property "b" without its comma and colon.
    '{"x":["a" "b" "c"}',
    // The last comma may announce an item of the list.
    '{"k":[5,{"b":1,"c" 2,}',
  ])("is never safe when the other place needs a guess: %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    // Validation does not look for other places, so the button is enabled.
    expect(validate(input).eligibility.isEligible).toBe(true);
  });
});

describe("the label of a choice", () => {
  const labels = (input: string): readonly string[] => {
    const result = analyzeJsonRepair(input);
    if (result.kind !== "ambiguous") throw new Error(result.kind);
    return result.choices.map((choice) => choice.summary);
  };

  it("names only the closers that differ", () => {
    expect(labels('[{"a":[1},\n{"a":[[1,2]}]')).toEqual([
      "Add ] at line 2, column 12.",
      "Add ] at line 2, column 9.",
    ]);
  });

  it("counts every kind of line break once", () => {
    expect(labels("[\r\n[1,\r2,\n3]")).toEqual([
      "Add ] at the end.",
      "Add ] at line 3, column 2.",
      "Add ] at line 2, column 3.",
    ]);
  });

  it("stays short for a long run of closers", () => {
    const input = `[${'{"a":'.repeat(50_000)}[1,2]`;

    expect(labels(input)).toEqual([
      "Add }}}}}}… (50001) at the end.",
      "Add ]}}}}}… (50001) at line 1, column 250004.",
    ]);
  });
});

describe("the limit of changes", () => {
  const count = MAX_REPAIR_CHANGES + 1;

  it.each([
    ["equals signs", (many: number) => `{${'""=1,'.repeat(many)}"":1}`],
    ["arrows", (many: number) => `{${'""=>1,'.repeat(many)}"":1}`],
    ["semicolons", (many: number) => `[${"1;".repeat(many)}1]`],
    ["extra commas", (many: number) => `{"a":1,${",".repeat(many)}"b":2}`],
    ["closers of inner lists", (many: number) => `[${'{"":[1},'.repeat(many)}1]`],
    ["closers of inner objects", (many: number) => `[${'[{"":1],'.repeat(many)}1]`],
  ])(
    "counts %s",
    (_name, build) => {
      expect(findRepairLimitBreach(build(count))?.limit).toBe("changes");
      expect(findRepairLimitBreach(build(count - 1))).toBeNull();
    },
    30_000,
  );

  it("does not take a list without its closer for a deeper level", () => {
    expect(findRepairLimitBreach(`[${'{"a":[1},'.repeat(200_000)}1]`)).toBeNull();
  }, 30_000);
});
