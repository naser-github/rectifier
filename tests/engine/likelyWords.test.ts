/** True, False, None and comments, with the real rules. */
import { describe, expect, it, vi } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import { findLikelyReadings } from "../../src/engine/repair/likelyReadings";
import { searchLikelyRepairs } from "../../src/engine/repair/likelySearch";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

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

const WORDS: Likely = [
  ["True", "true", ["True"]],
  ["[False]", "[false]", ["False"]],
  ['{"a":None}', '{"a":null}', ["None"]],
  ['{"a" True}', '{"a": true}', ["True"]],
  ['{"a"=None;"b":False,}', '{"a":null,"b":false}', ["None", "False"]],
  ["{'a': True, b: +1}", '{"a": true, "b": 1}', ["True"]],
  ["[True False]", "[true, false]", ["True", "False"]],
  // A non-breaking space behind the word is not a part of it.
  ['{"a":True\u00a0}', '{"a":true }', ["True"]],
  ["[None\u00a0]", "[null ]", ["None"]],
  ["True\u00a0", "true ", ["True"]],
  // The word means the same in a file that was cut.
  ["[True", "[true]", ["True"]],
  ['{"a":[None}', '{"a":[null]}', ["None"]],
];

const COMMENTS: Likely = [
  ["// a\n[1]", " \n[1]", ["// a"]],
  ["[1] # a", "[1]  ", ["# a"]],
  ["/* a */[1]/**/", " [1] ", ["/* a */", "/**/"]],
  ["[1/* x */2]", "[1, 2]", ["/* x */"]],
  ["[1,/* 2\n3 */ 4]", "[1,  4]", ["/* 2\n3 */"]],
  ["[1, // last\r\n]", "[1  \r\n]", ["// last"]],
  ['{"a" /* : */ 1}', '{"a":   1}', ["/* : */"]],
  ['{"a":1, /* "b":2 */ "c":3}', '{"a":1,   "c":3}', ['/* "b":2 */']],
  ['{"a":1, // "b": 2,\n"c":3}', '{"a":1,  \n"c":3}', ['// "b": 2,']],
  ["{/* 'x' \" */a:.5}", '{ "a":0.5}', ["/* 'x' \" */"]],
  ["[1/*a*//*b*/#c\n]", "[1   \n]", ["/*a*/", "/*b*/", "#c"]],
  ['\ufeff# a\n{"a":1}; // b', ' \n{"a":1}  ', ["# a", "// b"]],
  ["```json\n// a\n[1] // b\n```", " \n[1]  ", ["// a", "// b"]],
  ["{a/* x */: 1, b # y\n = 2}", '{"a" : 1, "b"  \n : 2}', ["/* x */", "# y"]],
  ["[`a`/* x */, “b”# y\n]", '["a" , "b" \n]', ["/* x */", "# y"]],
  ["[/* a */None/* b */]", "[ null ]", ["/* a */", "None", "/* b */"]],
  [
    '["a // b", "# c", "/* d */" /* e */]',
    '["a // b", "# c", "/* d */"  ]',
    ["/* e */"],
  ],
  ["['a # b', “c // d”, `/* e */` #\n]", '["a # b", "c // d", "/* e */"  \n]', ["#"]],
];

describe.each([...WORDS, ...COMMENTS])("likely: %j", (input, repaired, assumed) => {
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
});

describe("what stays manual", () => {
  it.each([
    // Not the word, not alone, or not in the place of a value
    "[TRUE]",
    "[true, NONE]",
    "[Truely]",
    "[-True]",
    "[True.x]",
    "[True\u0301]",
    "[True”]",
    '["a"True]',
    "[None(1)]",
    "[not True]",
    "[True or False]",
    "[True +1]",
    "[True\u00a0False]",
    '{"a":True\u00a0,"b":1}',
    // The quotes stand alone on their lines, so nothing says what is a comment.
    '{"q": “/* multi\nline */”}',
    "[`/* x\n */`]",
    "{True:1}",
    "{None:1}",
    "{True}",
    '{"a":1, True}',
    "[True,,1]",
    // A comment without its end, or with something left of it
    "[1 /*",
    "[1 /* a]",
    "[1 /*/ 2]",
    "[1 /* a /* b */ */]",
    "[1 / 2]",
    "// only this",
    "/* a */",
    '{"a": /* 1 */}',
    '{"u":http://x\n}',
    "tr/**/ue",
    "[1./* a */5]",
    // A fence with something around it
    "/* a */\n```\n[1]\n```",
    "```\n[1]\n```\n// a",
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });
});

describe("a comment together with a missing closer", () => {
  it.each([
    '{"a":1 // note, "b":2}',
    '{"a":1 # note, "b":2}',
    '{"a":[1 // note, 2]\n}',
    '{"a":{"b":1 /* } */, "c":2}',
    // Also when the comment stands somewhere else
    '// note\n{"a":[1,2}',
    '/* note */ {"a":1',
    "[/* note */[1,2]",
    // These add a whole container.
    '"a" /* { */ 1',
    '{"a":1 /* [ */ 2}',
    '# note\n"a" "b"',
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    // The comment waits for the other error, which only the user can fix.
    expect(new Set(states)).toEqual(new Set(["blocked", "manual"]));
  });
});

describe("the search itself, without the verifier", () => {
  it("offers no closer beside a comment, and counts the meaning", () => {
    expect(searchLikelyRepairs('{"a":1 // note, "b":2}')).toEqual([null]);
    expect(searchLikelyRepairs("[/* note */[1,2]")).toEqual([null, null]);
  });

  it("does not read a comment without its end", () => {
    expect(findLikelyReadings("[True] /* a")).toEqual([]);
  });
});

describe("words where the structure is unclear", () => {
  it.each([
    ['"a" True', ['{"a": true}', '["a", true]']],
    ['{"a":None True}', ['{"a":[null, true]}', '[{"a":null}, true]']],
    ["[[True,2]", ["[[true,2]]", "[[true],2]"]],
  ])("gives choices for %j", (input, repaired) => {
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(analysis.choices.map(({ repairedText }) => repairedText)).toEqual(repaired);
    expect(analysis.choices.every(({ assumptions }) => assumptions.length > 0)).toBe(
      true,
    );
    expect(new Set(analysis.choices.map(({ summary }) => summary)).size).toBe(2);
    expect(validate(input).isEligible).toBe(true);
    expect(validate(input).states).toContain("likely");
  });
});

describe("text that only looks like a rule", () => {
  it.each([
    ['["True" "None"]', '["True", "None"]'],
    ['["a // b" "# c"]', '["a // b", "# c"]'],
    ["['/* a */']", '["/* a */"]'],
    ['{"True" 1}', '{"True": 1}'],
  ])("never changes in %j", (input, repaired) => {
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "safe") throw new Error(analysis.kind);
    expect(analysis.candidate.repairedText).toBe(repaired);
    expect(analysis.candidate.assumptions).toEqual([]);
  });
});
