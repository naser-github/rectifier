/** Several documents, and properties without their outer braces, with the real rules. */
import { describe, expect, it, vi } from "vitest";

import type { RepairAssumption } from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import {
  assumesOnlyOuterPair,
  searchLikelyRepairs,
} from "../../src/engine/repair/likelySearch";
import { outlineRepair, searchSyntaxRepairs } from "../../src/engine/repair/rules";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { assume } from "../fixtures/madeUpLikelyRules";

const validate = (text: string) => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "job",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  return {
    isEligible: response.eligibility.isEligible,
    states: response.diagnostics.map(({ repairState }) => repairState),
  };
};

type Likely = readonly (readonly [
  input: string,
  repaired: string,
  assumed: readonly string[],
])[];

const DOCUMENTS: Likely = [
  ['{"a":1}\n{"a":2}', '[{"a":1},\n{"a":2}]', ['{"a":1}\n{"a":2}']],
  ["[1]\r\n[2]\r\n", "[[1],\r\n[2]]\r\n", ["[1]\r\n[2]"]],
  ["{}\r[]", "[{},\r[]]", ["{}\r[]"]],
  [
    ' {\n "a": [1,\n 2]\n } \t\n\n\t{ "b": "}\\n{" }\n{}',
    ' [{\n "a": [1,\n 2]\n }, \t\n\n\t{ "b": "}\\n{" },\n{}]',
    ['{\n "a": [1,\n 2]\n } \t\n\n\t{ "b": "}\\n{" }\n{}'],
  ],
  // Together with safe repairs inside each document, and around all of them
  [
    '{"a":1 "b":2,}\n{c:.5;"d"=[1 2]}',
    '[{"a":1, "b":2},\n{"c":0.5,"d":[1, 2]}]',
    ['{"a":1 "b":2,}\n{c:.5;"d"=[1 2]}'],
  ],
  ["['a']\n[“b\t”]", '[["a"],\n["b\\t"]]', ["['a']\n[“b\t”]"]],
  ["\ufeff[1]\n[2];", "[[1],\n[2]]", ["[1]\n[2]"]],
  ['```json\n{"a":1}\n{"a":2}\n```', '[{"a":1},\n{"a":2}]', ['{"a":1}\n{"a":2}']],
  // Together with other assumptions
  [
    '{"a":True}\n{"a":"x\n}\n{"b: "y\nz"}',
    '[{"a":true},\n{"a":"x"\n},\n{"b": "y\\nz"}]',
    ['{"a":True}\n{"a":"x\n}\n{"b: "y\nz"}', "True", '"x', '"b', '"y\nz"'],
  ],
];

const PROPERTIES: Likely = [
  ['"a":1,"b":2', '{"a":1,"b":2}', ['"a":1,"b":2']],
  ['"a":1', '{"a":1}', ['"a":1']],
  [
    '\n  "a": {"b": [1]},\n  "c": [{"a": 1}]\n',
    '\n  {"a": {"b": [1]},\n  "c": [{"a": 1}]}\n',
    ['"a": {"b": [1]},\n  "c": [{"a": 1}]'],
  ],
  // Together with safe repairs
  [
    `'a':1 "b"=.5;"c":[1,],"d" 2,e:3;`,
    '{"a":1, "b":0.5,"c":[1],"d": 2,"e":3}',
    [`'a':1 "b"=.5;"c":[1,],"d" 2,e:3`],
  ],
  ['"a":1\n"b":2', '{"a":1,\n"b":2}', ['"a":1\n"b":2']],
  ['\ufeff"a":1', '{"a":1}', ['"a":1']],
  ['```\n"a":1\n```', '{"a":1}', ['"a":1']],
  // Together with other assumptions
  [
    '"a": "x,\n"b: "y",\n"c": None',
    '{"a": "x",\n"b": "y",\n"c": null}',
    ['"a": "x,\n"b: "y",\n"c": None', '"x', '"b', "None"],
  ],
  [
    '"u": "http://x.y\n"b": 1',
    '{"u": "http://x.y",\n"b": 1}',
    ['"u": "http://x.y\n"b": 1', '"http://x.y'],
  ],
];

describe.each([...DOCUMENTS, ...PROPERTIES])(
  "likely: %j",
  (input, repaired, assumed) => {
    it("has one verified repair that names every assumption", () => {
      const analysis = analyzeJsonRepair(input);

      if (analysis.kind !== "likely") throw new Error(analysis.kind);
      const { assumptions, repairedText, verification } = analysis.candidate;
      expect(repairedText).toBe(repaired);
      expect(
        assumptions.map(({ endOffset, startOffset }) =>
          input.slice(startOffset, endOffset),
        ),
      ).toEqual(assumed);
      expect(verification).toMatchObject({ preservation: "with-assumptions" });
    });

    it("enables the button without creating a candidate", () => {
      const generate = vi.spyOn(candidates, "generateVerifiedRepairCandidates");
      const { isEligible, states } = validate(input);

      expect(generate).not.toHaveBeenCalled();
      generate.mockRestore();
      expect(isEligible).toBe(true);
      expect(states.filter((state) => state === "likely")).toHaveLength(assumed.length);
      expect(states.every((state) => state === "likely" || state === "eligible")).toBe(
        true,
      );
    });
  },
);

describe("what stays manual", () => {
  it.each([
    // Not every document is an object or a list that starts on a new line.
    "1 2",
    "1\n2",
    '{"a":1}{"a":2}',
    '{"a":1} {"a":2}',
    '{"a":1}\n{"a":2} {"a":3}',
    '{"a":1}\n2',
    '"x"\n{"a":1}',
    '"a"\n"b"\n"c"',
    '{"a":1}\n\u00a0{"a":2}',
    '{"a":1}\nnull\n{"a":2}',
    // With separators the brackets of a list may be lost, or the file is cut.
    '{"a":1},\n{"a":2}',
    '{"a":1}\n{"a":2},',
    '{"a":1};\n{"a":2}',
    "[1]\n,[2]",
    // A document that is not complete
    '{"a":1}}',
    '{"a":1}\n{"a":2}}',
    '{"a":1}\n{"a":2',
    '{"a":[1}\n{"a":[2]}',
    '{"a":1\n{"a":2}',
    '{"a":1}\n{"a":}',
    '{"a":1}\n[,1]',
    '{"a":[1,2}\n{"a":3]}',
    // Its two meanings each add a container.
    '{"a":1 2}\n{"b":1}',
    '{"b":1}\n{"a":1 2}',
    '"a":1 2',
    // Properties whose first name is not certain
    'a:1,"b":2',
    '"a"=1,"b":2',
    '"a" 1,"b":2',
    '"name: "John"',
    '"name: "John",\n"x":1',
    '"He said: "Hello"',
    '"a\nb":1',
    '"a\n:1,\n"b":2',
    "1:2",
    ':1,"b":2',
    // Properties that are cut, or with only one brace
    '"a":1,',
    '"a":1,"b"',
    '"a":1,"b":',
    '"a":',
    '"a":{"b":1',
    '"a":1}',
    '{"a":1},"b":2',
    '"a":[1,"b":2',
    // A name that comes back may start the next object.
    '"a":1,"a":2',
    '"id":1,"x":2\n"id":2,"x":3',
    `"id":1,'\\u0069d':2`,
    '"id":1,"b":2,id:3',
    '"id":1\n"id" 2',
    // Something else between the properties
    '"a":1,{"b":2}',
    '"a":1\n{"b":2}',
    '"a":1,2',
    '"a":1,,"b":[1,,2]',
    '"a":1;b:2',
    '"a":1\n"b: 2\n"c":3',
    // The end of a text at the end of the input is never assumed.
    '"a":"x',
    '"a":"x\n',
    '{"a":1}\n{"a":"x',
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });

  it.each([
    '// a\n{"a":1}\n{"a":2}',
    '{"a":1} // b\n{"a":2}',
    '{"a":1}\n/* , */\n{"a":2}',
    '{"a":1}\n{"a":2 /* c */}',
    '# a\n"a":1',
    '"a":1, // "b":2\n"c":3',
    '"a":1 /* } */',
  ])("adds no brackets or braces beside a removed comment: %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(new Set(states)).toEqual(new Set(["blocked", "manual"]));
  });
});

describe("lines that may be documents, of which one lacks its closer", () => {
  it.each([
    "[1,2\n[3,4]",
    "[1,2\n[3,4]\n[5,6]",
    '{"a":[1\n{"a":[2]}',
    '["x"\n["y"]',
    "[[1]\n[2]",
    '{"items":[{"a":1}\n{"items":[{"b":2}]}',
    "\n\n[1,2\n\n[3,4]",
    // A space that is no line break does not end the first line.
    "\ufeff\u00a0[1,2\n[3,4]",
    // Its colon is missing as well.
    '{"a" [1\n{"a":[2]}',
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });

  it.each([
    // The comma, the kind of the brackets, or the closer says that it is one list.
    ["[1,2,\n[3,4]", "ambiguous"],
    ["[1,2 [3,4]", "ambiguous"],
    ['[\n{"a":1}\n{"a":2}', "safe"],
    ["[1,2\n[3,4]]", "safe"],
    ['{"a":[1,\n{"b":2}', "safe"],
    // Items stand on lines of their own already.
    ['{\n  "data": [\n    {"id": 1},\n    {"id": 2}\n    {"id": 3}\n', "safe"],
    ['{"items":[\n {"a":1}\n {"b":2}\n', "safe"],
    ['[["a"],\n["b"]\n["c"]', "safe"],
    ['[\n["a"]\n["b"]\n', "safe"],
    // What stands in front of the line break can only be a name.
    ['{"a"\n{}', "safe"],
    ['{"a":1,"b"\n{"c":2}', "safe"],
  ])("does not stand in the way of %j", (input, kind) => {
    expect(analyzeJsonRepair(input).kind).toBe(kind);
    expect(validate(input).isEligible).toBe(true);
  });
});

describe("a text and a value without a structure", () => {
  it.each(['"name" "John"', '"name"\n"John"', '"a" 1'])(
    "still gives its two choices: %j",
    (input) => {
      const analysis = analyzeJsonRepair(input);

      if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
      expect(analysis.choices).toHaveLength(2);
      expect(
        analysis.choices.every(({ assumptions }) => assumptions.length === 0),
      ).toBe(true);
    },
  );
});

describe("another meaning of a text", () => {
  it("gives choices, and each names the braces as well", () => {
    const input = '"x":0,\n"a\n" 1,\n"b":2';
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(analysis.choices.map(({ repairedText }) => repairedText)).toEqual([
      '{"x":0,\n"a\\n": 1,\n"b":2}',
      '{"x":0,\n"a":\n" 1",\n"b":2}',
    ]);
    for (const { assumptions } of analysis.choices) {
      expect(assumptions[0]?.kind).toBe("missing-outer-braces");
    }
    expect(new Set(analysis.choices.map(({ summary }) => summary)).size).toBe(2);
    expect(validate(input).isEligible).toBe(true);
  });

  it("offers none when one of them has a name that comes back", () => {
    const input = '"a":0,\n"a\n" 1,\n"b":2';
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).isEligible).toBe(false);
  });
});

describe("whether only the outer list or braces are assumed", () => {
  const LIST = assume("documents-to-array", 0, 9);
  const BRACES = assume("missing-outer-braces", 0, 9);

  it.each<[string, readonly RepairAssumption[], boolean]>([
    ["a list", [LIST], true],
    ["braces", [BRACES], true],
    ["nothing", [], false],
    ["another assumption", [assume("python-word", 1, 5)], false],
    ["a list and another assumption", [LIST, assume("python-word", 1, 5)], false],
  ])("says so for %s", (_name, assumptions, expected) => {
    expect(assumesOnlyOuterPair(assumptions)).toBe(expected);
  });

  // The analysis and the button do not look for such a meaning then.
  it.each(
    [...DOCUMENTS, ...PROPERTIES]
      .filter(([, , assumed]) => assumed.length === 1)
      .map(([input]) => input),
  )("is only true for an input without a meaning as it is: %j", (input) => {
    expect(
      searchLikelyRepairs(input).map(
        (repair) => repair !== null && assumesOnlyOuterPair(repair.assumptions),
      ),
    ).toEqual([true]);
    expect(outlineRepair(input)).toBeNull();
    expect(searchSyntaxRepairs(input).kind).toBe("none");
  });
});
