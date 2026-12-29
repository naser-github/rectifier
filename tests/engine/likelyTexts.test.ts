/** A missing closing quote, and line breaks inside text, with the real rules. */
import { describe, expect, it, vi } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import * as likelyReadings from "../../src/engine/repair/likelyReadings";
import { MAX_REPAIR_CHANGES } from "../../src/engine/repair/limits";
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

const NAMES: Likely = [
  ['{"name: "John"}', '{"name": "John"}', ['"name']],
  ['{"name : "John"}', '{"name" : "John"}', ['"name']],
  ['{"name:\u00a0"John"}', '{"name": "John"}', ['"name']],
  ['{"a: "x","b: "y"}', '{"a": "x","b": "y"}', ['"a', '"b']],
  // The last colon belongs to the property.
  ['{"a: b: "x"}', '{"a: b": "x"}', ['"a: b']],
  ['{"name: ""}', '{"name": ""}', ['"name']],
  ["{'name: 'it\\'s'}", '{"name": "it\'s"}', ["'name"]],
  ["{`name: `x`}", '{"name": "x"}', ["`name"]],
  ['{"a":1 "b: "x"}', '{"a":1, "b": "x"}', ['"b']],
  ['{"a\tb: "x"}', '{"a\\tb": "x"}', ['"a\tb']],
];

const LINES: Likely = [
  ['{"a": "x,\n"b": 1}', '{"a": "x",\n"b": 1}', ['"x']],
  ['{"a": "x\n"b": 1}', '{"a": "x",\n"b": 1}', ['"x']],
  ['{"a": "x \t,\r\n"b": 1}', '{"a": "x" \t,\r\n"b": 1}', ['"x']],
  ['["x\u00a0\n]', '["x" \n]', ['"x']],
  ['["editor\n"viewer\n]', '["editor",\n"viewer"\n]', ['"editor', '"viewer']],
  ["['x,\n'y']", '["x",\n"y"]', ["'x"]],
  ["[`x\n]", '["x"\n]', ["`x"]],
  // Everything on the line belongs to the text, also what looks like a comment.
  ['["http://x.y // z\n]', '["http://x.y // z"\n]', ['"http://x.y // z']],
  ['["True\n]', '["True"\n]', ['"True']],
  ['["\\u0041\\n\tb\n]', '["\\u0041\\n\\tb"\n]', ['"\\u0041\\n\tb']],
  // The end of the file can be cut as well.
  ['{"a":["x\n}', '{"a":["x"]\n}', ['"x']],
];

const LINE_BREAKS: Likely = [
  ['{"a":"x\ny"}', '{"a":"x\\ny"}', ['"x\ny"']],
  ["['x\ny']", '["x\\ny"]', ["'x\ny'"]],
  ["['x\r\n\"y\"']", '["x\\r\\n\\"y\\""]', ["'x\r\n\"y\"'"]],
  // The first line cannot be a text of its own: then a word touches the next one.
  ['["a, b\n","c"]', '["a, b\\n","c"]', ['"a, b\n"']],
  [
    '{"a":"x; y\n","b":"[z]\n"}',
    '{"a":"x; y\\n","b":"[z]\\n"}',
    ['"x; y\n"', '"[z]\n"'],
  ],
  ['["x\r\n\ry"]', '["x\\r\\n\\ry"]', ['"x\r\n\ry"']],
  ["['x\n\"y\"']", '["x\\n\\"y\\""]', ["'x\n\"y\"'"]],
  ['["x\t\ny"]', '["x\\t\\ny"]', ['"x\t\ny"']],
  ['{"a\nb" 1,}', '{"a\\nb": 1}', ['"a\nb"']],
];

const MIXED: Likely = [
  [
    '{"a: "x\n"b":True // c\n}',
    '{"a": "x",\n"b":true  \n}',
    ['"a', '"x', "True", "// c"],
  ],
];

const ALL = [...NAMES, ...LINES, ...LINE_BREAKS, ...MIXED];

describe.each(ALL)("likely: %j", (input, repaired, assumed) => {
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

describe("the search for readings", () => {
  it.each(['{"a: "x"}', '{"a: " 1,\n"b":2}', '{"a" 1}', '["Hi, Bob\n" 1]'])(
    "runs once for the error list and the button of %j",
    (input) => {
      const find = vi.spyOn(likelyReadings, "findLikelyReadings");
      validate(input);

      expect(find).toHaveBeenCalledTimes(1);
      find.mockRestore();
    },
  );
});

describe("the characters of a text", () => {
  it("all stay, in their order", () => {
    const content = "a\\u00e9 \tb: c 😀 é\u0301\u200b \\\\ {n}".replace(/[{}]/gu, "/");
    const kept = JSON.parse(`"${content.replace("\t", "\\t")}"`) as string;
    const read = (input: string): unknown => {
      const analysis = analyzeJsonRepair(input);
      if (analysis.kind !== "likely") throw new Error(analysis.kind);
      return JSON.parse(analysis.candidate.repairedText);
    };

    expect(read(`["${content}  ,\n1]`)).toEqual([kept, 1]);
    expect(read(`{"${content}: "x"}`)).toEqual({ [kept]: "x" });
    expect(read(`["${content}\n${content}"]`)).toEqual([`${kept}\n${kept}`]);
  });
});

describe("what stays manual", () => {
  it.each([
    '{ "name": "John }',
    '{"a":1,"b":"hel',
    '{"a":1,"b":"hel\n',
    '{"a":"say "hi" now"}',
    '{"a": x"}',
    '{name": 1}',
    // Something else on the line
    '{"a":"x, y\n}',
    '["x,,\n1]',
    '["a]\n]',
    '{"a":"x}\n}',
    "[\"it's\n]",
    '["a”\n]',
    '[" \n1]',
    // Only a comment follows
    '["x\n# c',
    // The name does not end here
    '{": "x"}',
    '{"a\': "x"}',
    '{"b":"a: "x"}',
    '{"a: "}',
    // Quotes that no rule closes
    "[“x\n]",
    "[“x\ny”]",
    "[`x\ny`]",
    // Escapes, and more than one text
    '["\\q\n]',
    '["\\q\n"]',
    "['a\n\",\"b']",
    // Another kind of quotes beside it hides where a text ends.
    "['a' \"x\n]",
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });

  it("keeps the comma of a text on one line", () => {
    const analysis = analyzeJsonRepair('["a, b" 1]');
    expect(analysis.kind === "safe" && analysis.candidate.repairedText).toBe(
      '["a, b", 1]',
    );
  });
});

describe("a text with an assumed end that may hold a whole property", () => {
  it.each([
    // As a name
    '{\n  "id": 7,\n  "name: John\n  "city: Dhaka\n}',
    '{"a: 1\n"b: 2\n}',
    '{"id": 7, "active: true\n "x"}',
    '{"a: x\n {"b":1}}',
    '{"a=1\n"b=2\n}',
    '{"a: 1\n" 2}',
    '{"a:\nb": 1}',
    '{"x":1 "a: 1\n": 2}',
    "{'a: 1\n'b'}",
    '{"x":[1\n"a: 1\n"b"\n}',
    // Behind the value before it
    '{\n  "name": "John"\n  "age: 5\n}',
    '{\n  "active": true\n  "age: 5\n}',
    '{"a: "x\n "b: 1\n}',
    '{"a": "x\n "b: 1\n}',
    '{"a": "x\n "b: 1\n "c: 2\n}',
    '{"a": "x: 1\n "b"}',
    // In a list without its own closer
    '{\n "id": 7,\n "tags": ["x", "y",\n "age: 5\n}',
    '{\n "id": 7,\n "tags": ["x", "y"\n "age: 5\n}',
    '{"a":["x",\n"b: 2,\n"c"\n}',
    '{"a":["b: 2,\n"c":3}',
    '["x",\n"b: 2\n',
    '{"k":[1,{"b":2},\n"b: 2\n}',
    // In a list that may have ended right behind it
    '[["q","a: 1\n b",3]',
    '[["q",\n"a: 1\n,3]',
    // Behind a colon that the input does not have
    '{"a" "b: 1\n}',
    '{"a"="b: 1\n}',
    // Outside every container, with something beside it
    '"name: John\n"x"',
    '"x"\n"name: John\n"',
    '{"a":1}\n"b: 2\n]',
    // Other forms of the two signs
    '{"name\\u003a John\n "x"}',
    '{"name\\u003D John\n "x"}',
    '{"name\\uFF1A John\n "x"}',
    '{"a： 1\n "b： 2\n}',
    '{"a ＝ 1\n "b ＝ 2\n}',
    '{"name => John\n "x"}',
  ])("asks for a manual fix of %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });

  it.each<[string, unknown]>([
    // Directly behind the colon of a name
    ['{"x":"a: 1\n}', { x: "a: 1" }],
    ['{"x":"a=1\nb: 2"}', { x: "a=1\nb: 2" }],
    ['{"x: "a: 1\n}', { x: "a: 1" }],
    ['{"u":"http://x.y\n"b":[1}', { b: [1], u: "http://x.y" }],
    ['{"y":"a: 1,\n"b":2', { b: 2, y: "a: 1" }],
    // In a list with both of its brackets
    ['["a: 1\n"b: 2\n]', ["a: 1", "b: 2"]],
    ['{"tags":["x",\n"age: 5\n],"b":1}', { b: 1, tags: ["x", "age: 5"] }],
    ['["a: 1\n",{"b":2]', ["a: 1\n", { b: 2 }]],
    // The whole input
    ['"a: 1\nb"', "a: 1\nb"],
  ])("still takes it where it can only be a value in %j", (input, value) => {
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "likely") throw new Error(analysis.kind);
    expect(JSON.parse(analysis.candidate.repairedText)).toEqual(value);
    expect(validate(input).isEligible).toBe(true);
  });
});

/** Stated in section 8.5 of `doc/prd.md`. */
describe("a quote that touches the next character", () => {
  it("only opens the value behind a name without its quote", () => {
    const analysis = analyzeJsonRepair('{"n: "1\n}');

    if (analysis.kind !== "likely") throw new Error(analysis.kind);
    expect(analysis.candidate.repairedText).toBe('{"n": "1"\n}');
    expect(analysis.candidate.assumptions.map(({ kind }) => kind)).toEqual([
      "missing-name-quote",
      "missing-line-quote",
    ]);
  });
});

describe("a meaning that cannot be offered", () => {
  it.each([
    // The first line can be a text that no rule closes.
    '["Hello, Bob\n" 1,\n2]',
    '["a}\n" 1,\n2]',
    '["a]\n" 1,\n2]',
    '["it\'s\n" 1,\n2]',
    '["a “b”\n" 1,\n2]',
    '["m\n"[2,\n3]',
    // The rest of the line can belong to the text.
    '{"note: " 1,,\n"b":2}',
    '{"note: " [1],\n"b":2}',
    '{"x":{"note: " 1},\n"b":2}',
    '{"note: " \'x\',\n"b":2}',
    '{"note: " 1 /* c */,,\n"b":2}',
    '{"note: " 1 // x, y\n,"b":2}',
    // A quote of another kind can end the name.
    '{"a\': " 1,\n"b":2}',
    // The text can end in front of the semicolon.
    '{\n"a":"x;\n"b":1;\n"c":2\n}',
    '["x;\n1]',
    '{"note: " 1;\n"b":2}',
    // A text in backticks can hold its line break.
    "[`a\n` 1,\n2]",
    // Quotes of two kinds stand beside each other.
    "[\"a\n 'b',\n\" 1,\n2]",
    // As it is, a comma and a colon are missing at one place.
    '{"b":2 "a: " 1,\n"c":3}',
  ])("leaves no other one to offer in %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });

  it.each([
    // No text ends on its line here.
    ['{"a: b" 1}', "safe"],
    ['{"a: b" 1, "b":2}', "safe"],
    ['{"a":"x, y\n","b":1}', "likely"],
    ['{"a":"x, y\n"\n}', "likely"],
    ['{"a":"Dear Bob,\n\nyour order, no. 5\n","b":"z"}', "likely"],
  ])("does not stand in the way of %j", (input, kind) => {
    expect(analyzeJsonRepair(input).kind).toBe(kind);
    expect(validate(input).isEligible).toBe(true);
  });
});

describe("more than one meaning", () => {
  type Choice = readonly [repaired: string, summary: string, assumptions: number];

  it.each<[string, readonly Choice[]]>([
    [
      '["a\n" 2,\n3]',
      [
        ['["a\\n", 2,\n3]', 'Read "a\\n" as one text with its line breaks', 1],
        ['["a",\n" 2",\n3]', 'Read "a" as text that ends on its line', 2],
      ],
    ],
    [
      '{"a\n" 1,\n"b":2}',
      [
        ['{"a\\n": 1,\n"b":2}', 'Read "a\\n" as one text with its line breaks', 1],
        ['{"a":\n" 1",\n"b":2}', 'Read "a" as text that ends on its line', 2],
      ],
    ],
    [
      '{"a\n" True,\n"b":2}',
      [
        ['{"a\\n": true,\n"b":2}', 'Read "a\\n" as one text with its line breaks', 2],
        ['{"a":\n" True",\n"b":2}', 'Read "a" as text that ends on its line', 2],
      ],
    ],
  ])("gives choices for %j", (input, choices) => {
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(
      analysis.choices.map(({ assumptions, repairedText, summary }) => [
        repairedText,
        summary,
        assumptions.length,
      ]),
    ).toEqual(choices);
    expect(analysis.manualGuidance).not.toMatch(/preserves the same data tokens/u);
    expect(validate(input).isEligible).toBe(true);
  });

  it("shortens a long text in the label", () => {
    const analysis = analyzeJsonRepair(`{"${"😀".repeat(500)}\n" 1,\n"b":2}`);

    if (analysis.kind !== "ambiguous") throw new Error(analysis.kind);
    expect(analysis.choices[1]?.summary).toBe(
      `Read "${"😀".repeat(40)}…" as text that ends on its line`,
    );
  });

  it.each([
    // Eight meanings
    '{"a\n" 1,\n"b\n" 2,\n"c\n" 3,\n"d":4}',
    // One of the two needs a closer beside a comment, so it cannot be offered.
    '{"a\n" /* c */ 1,\n"b":2',
    // What is missing may stand at the end of the first text.
    '["a,\n" 2,\n3]',
    '{"a: " 1,\n"b":2}',
    '{"a: " True,\n"b":2}',
  ])("offers none when it cannot offer all: %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    const { isEligible, states } = validate(input);
    expect(isEligible).toBe(false);
    expect(states).toContain("manual");
  });
});

describe("a large input", () => {
  it("stops at the limit behind a text without its quote", () => {
    const input = `["a,\n${"0 ".repeat(MAX_REPAIR_CHANGES + 1)}0]`;

    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).isEligible).toBe(false);
  }, 30_000);

  it("is repaired when one missing quote turns it inside out", () => {
    const rows = `  "k": "a b",\n`.repeat(500_000);
    const input = `{\n  "a": "x,\n${rows}  "z": 1\n}`;
    const analysis = analyzeJsonRepair(input);

    expect(analysis.kind === "likely" && analysis.candidate.edits).toHaveLength(1);
    expect(validate(input)).toEqual({ isEligible: true, states: ["likely"] });
  }, 60_000);
});
