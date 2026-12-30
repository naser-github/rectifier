/** Bare names, numbers in another form, and characters around the JSON. */
import { describe, expect, it, vi } from "vitest";

import type { RepairAnalysisResult, RepairCandidate } from "../../src/domain/repair";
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

const safe = (input: string): RepairCandidate => {
  const result = analyzeJsonRepair(input);
  if (result.kind !== "safe")
    throw new Error(`${input.slice(0, 80)} is ${result.kind}`);
  return result.candidate;
};

const textsOf = (result: RepairAnalysisResult): readonly string[] =>
  result.kind === "ambiguous"
    ? result.choices.map((choice) => choice.repairedText).sort()
    : [];

const NBSP = "\u00a0";
const BOM = "\ufeff";

type Repairs = readonly (readonly [input: string, repaired: string])[];

const NAMES: Repairs = [
  ["{a:1}", '{"a":1}'],
  ['{name:"John",age:3}', '{"name":"John","age":3}'],
  ["{_a:1,$b:2,c-d:3,e2:4,$:5,_:6}", '{"_a":1,"$b":2,"c-d":3,"e2":4,"$":5,"_":6}'],
  ["{é:1,ключ:2,名前:3,𐐀:4}", '{"é":1,"ключ":2,"名前":3,"𐐀":4}'],
  ["{ a : 1 }", '{ "a" : 1 }'],
  ["{a\n:1}", '{"a"\n:1}'],
  ["{a:1,a:2}", '{"a":1,"a":2}'],
  ["{constructor:1,__proto__:2}", '{"constructor":1,"__proto__":2}'],
  ["{nullable:1,trueish:2,on:3,no:4}", '{"nullable":1,"trueish":2,"on":3,"no":4}'],
  ["[{a:{b:[{c:true}]}}]", '[{"a":{"b":[{"c":true}]}}]'],
  // Beside other repairs
  ["{a=1}", '{"a":1}'],
  ["{a => 1}", '{"a" : 1}'],
  ["{a:'b',}", '{"a":"b"}'],
  ["{a:1,,b:2}", '{"a":1,"b":2}'],
  ['{a:1 "b":2}', '{"a":1, "b":2}'],
  ["{a:1", '{"a":1}'],
  ["{a:[1}", '{"a":[1]}'],
  ["[{a:1]", '[{"a":1}]'],
];

const NUMBERS: Repairs = [
  ["[.5,-.5,+1]", "[0.5,-0.5,1]"],
  ["[+0.10000000000000000001]", "[0.10000000000000000001]"],
  ["[.10000000000000000001]", "[0.10000000000000000001]"],
  ["[+12345678901234567890]", "[12345678901234567890]"],
  ["[+1.50E+2,-.50e-3,.0]", "[1.50E+2,-0.50e-3,0.0]"],
  ["[+0]", "[0]"],
  ["+1", "1"],
  ['{"a":+1}', '{"a":1}'],
  // Beside other repairs
  ['{"a" .5}', '{"a": 0.5}'],
  ["[1;+2]", "[1,2]"],
  ["[+1,]", "[1]"],
  ["[+1", "[1]"],
  ['{"a":[.5}', '{"a":[0.5]}'],
  ["{a:+1}", '{"a":1}'],
  ['{"a":1 "b":+2}', '{"a":1, "b":2}'],
];

const SURROUNDINGS: Repairs = [
  // A byte order mark
  [`${BOM}{"a":1}`, '{"a":1}'],
  [`${BOM} [1 2]`, " [1, 2]"],
  [`${BOM}1`, "1"],
  // One semicolon at the end
  ['{"a":1};', '{"a":1}'],
  ['{"a":1} ;\n', '{"a":1} \n'],
  ["{a:1,};", '{"a":1}'],
  ['{"a":[1};', '{"a":[1]}'],
  ["1;", "1"],
  // A non-breaking space
  [`{${NBSP}"a":1}`, '{ "a":1}'],
  [`${NBSP}{"a":${NBSP}${NBSP}1${NBSP}}${NBSP}`, ' {"a":  1 } '],
  [`{"a"${NBSP}:1}`, '{"a" :1}'],
  [`{a${NBSP}:${NBSP}.5}`, '{"a" : 0.5}'],
  [`{“a”${NBSP}:‘b’${NBSP}}`, '{"a" :"b" }'],
  [`[${NBSP}1${NBSP}]`, "[ 1 ]"],
  [`{"a":[1${NBSP}}`, '{"a":[1] }'],
  // A code fence
  ['```json\n{"a":1}\n```', '{"a":1}'],
  ['```\n{"a":1}\n```', '{"a":1}'],
  ['```json \r\n{"a":1}\r\n```\r\n', '{"a":1}\r\n'],
  ['\n```json\n\n{"a":"```"}\n\n```\n\n', '\n\n{"a":"```"}\n\n\n'],
  ["```json\n{a:1,\n};\n```", '{"a":1\n}'],
  [`${BOM}\`\`\`json\n[+1]\n\`\`\``, "[1]"],
  ["```json\n[1\n```", "[1]"],
];

const SAFE: Repairs = [...NAMES, ...NUMBERS, ...SURROUNDINGS];

describe.each(SAFE)("safe: %j", (input, repaired) => {
  it("has one verified repair", () => {
    const candidate = safe(input);

    expect(candidate.repairedText).toBe(repaired);
    expect(candidate.verification.dataPreserved).toBe(true);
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

describe("what stays manual", () => {
  it.each([
    // The name can also be a value.
    "{null:1}",
    "{true:1}",
    "{True:1}",
    "{TRUE:1}",
    "{None:1}",
    "{NaN:1}",
    "{undefined:1}",
    "{Infinity:1}",
    "{nil:1}",
    // Not a name
    "{1:2}",
    "{1a:2}",
    "{-a:1}",
    "{.5:1}",
    "{+1:1}",
    "{a.b:1}",
    "{a@:1}",
    "{a\u0301:1}",
    "{a b:1}",
    `{a${NBSP}b:1}`,
    "{a}",
    "{a 1}",
    "{a,b}",
    '{name": 1}',
    "{a“b”:1}",
    // Not in the place of a name
    '{"a":John Smith}',
    '{"u":http://x}',
    '{"a":b:1}',
    '{"a" b:1}',
    "[a:1]",
    '["x" a:1]',
    "a:1",
    "{a:b}",
    // Without its comma, or behind a semicolon as in `{name: string; age: number}`
    '{"a":1 b:2}',
    "{a:1 b:2}",
    '{"a":"x"b:2}',
    '{"x":{"a":1 b:2}',
    '{"a":1;b:2}',
    // Digits may be missing.
    "[5.]",
    "[01]",
    "[+01]",
    "[+5.]",
    "[.]",
    "[+]",
    "[-.]",
    "[.e5]",
    "[+-1]",
    "[-+1]",
    "[++1]",
    "[+.5]",
    "[.5.5]",
    "[+Infinity]",
    // It may be a sum, or one number in two parts.
    "[1 +2]",
    '["x" +1]',
    '["x"+1]',
    '[+1"x"]',
    "[1 .5]",
    "[+1 2]",
    "[.5 [1]]",
    "[[1] +2]",
    '{"a":+1 "b":2}',
    '{"a":1 +2}',
    '{"a":+1 2}',
    '{"a":"x" +1}',
    '"a" +1',
    "[[1 +2]",
    '{"x":[1 "a" +1}',
    // The quotes are mixed, and a number stands between them.
    `['a" +1 "b']`,
    `['a" 1, .5 "b']`,
    `[“a' -.5 'b”]`,
    // A character in another place
    `[1,${BOM}2]`,
    ` ${BOM}[1]`,
    `[1]${BOM}`,
    `${BOM}${BOM}[1]`,
    BOM,
    NBSP,
    // A value or a digit may be missing at the space.
    `[1${NBSP}234]`,
    `[1 ${NBSP} 234]`,
    `[1,${NBSP}]`,
    `[1,${NBSP}2]`,
    `[1${NBSP},2]`,
    `[1;${NBSP}2]`,
    `[${NBSP}]`,
    `{${NBSP}}`,
    `{"a"${NBSP}1}`,
    `{"a":1${NBSP}"b":2}`,
    `[[1]${NBSP}[2]]`,
    `"a"${NBSP}1`,
    "[1,\u20072]",
    // Semicolons
    '{"a":1};;',
    '{"a":1};{"b":2}',
    ";",
    '{"a":1;',
    '{"a":1,};x',
    // Not one complete fence around the JSON
    '```json\n{"a":1}',
    '{"a":1}\n```',
    '```json {"a":1}\n```',
    '```json\n{"a":1}```',
    '```js\n{"a":1}\n```',
    '```json5\n{"a":1}\n```',
    '````\n{"a":1}\n````',
    '```json\n{"a":1}\n````',
    'Here:\n```json\n{"a":1}\n```',
    '```json\n{"a":1}\n```\nDone',
    '```json\n{"a":1}\n```\n```json\n{"a":2}\n```',
    "```\n```",
    "```json\n\n```",
    '```json\n{"a":"b\n```',
    '```json\n{"a":1,\n```',
  ])("%j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).eligibility.isEligible).toBe(false);
  });
});

describe("beside a choice", () => {
  it.each([
    ["{x:{a:1,b:2}", ['{"x":{"a":1,"b":2}}', '{"x":{"a":1},"b":2}']],
    ["[[+1,.5]", ["[[1,0.5]]", "[[1],0.5]"]],
    ["{a:1 2}", ['{"a":[1, 2]}', '[{"a":1}, 2]']],
    [`${BOM}{"a":1 2}`, ['{"a":[1, 2]}', '[{"a":1}, 2]']],
    ['{b:.5,"a":1 2}', ['{"b":0.5,"a":[1, 2]}', '[{"b":0.5,"a":1}, 2]']],
    ['```json\n"a" 1\n```', ['{"a": 1}', '["a", 1]']],
    [`${NBSP}"a" 1`, [' {"a": 1}', ' ["a", 1]']],
  ])("changes every choice in the same way: %j", (input, expected) => {
    expect(textsOf(analyzeJsonRepair(input))).toEqual([...expected].sort());
    expect(validate(input).eligibility.isEligible).toBe(true);
  });
});

describe("the changes", () => {
  it("are named one by one, in the order of the text", () => {
    const input = `${BOM}\`\`\`json\n{${NBSP}a:-.5,b:+1};\n\`\`\``;

    expect(
      safe(input).edits.map(({ endOffset, kinds, replacement, startOffset }) => [
        ...kinds,
        input.slice(startOffset, endOffset),
        replacement,
      ]),
    ).toEqual([
      ["byte-order-mark", BOM, ""],
      ["code-fence", "```json\n", ""],
      ["non-breaking-space", NBSP, " "],
      ["unquoted-name", "a", '"a"'],
      ["number-form", "-.5", "-0.5"],
      ["unquoted-name", "b", '"b"'],
      ["number-form", "+1", "1"],
      ["final-semicolon", ";", ""],
      ["code-fence", "\n```", ""],
    ]);
  });

  it("are counted as changes, as many as the preview lists", () => {
    const { edits, summary } = safe("{'a':'say \"hi\"',`b`:“c”}");

    expect(edits).toHaveLength(10);
    expect(summary).toBe("Make 10 syntax changes. No keys or values change.");
  });

  it("say whether each value is written as before", () => {
    const preservation = (input: string) => {
      const { verification } = safe(input);
      return verification.result === "verified" ? verification.preservation : null;
    };

    expect(preservation(`${BOM}{a:${NBSP}1};`)).toBe("exact-source");
    expect(preservation("[.5]")).toBe("same-meaning");
    expect(preservation("[+1]")).toBe("same-meaning");
  });

  it("never touch the same characters inside a text", () => {
    const text = `"${BOM} ${NBSP} .5 +1 a:1; \`\`\`"`;

    expect(safe(`[${text},]`).repairedText).toBe(`[${text}]`);
    expect(safe(`{a:'${BOM}${NBSP}+1'}`).repairedText).toBe(`{"a":"${BOM}${NBSP}+1"}`);
  });
});

describe("the limit of changes", () => {
  const count = MAX_REPAIR_CHANGES + 1;

  it.each([
    ["names", (many: number) => `{${"a:1,".repeat(many)}"b":1}`],
    ["names before an equals sign", (many: number) => `{${"a=1,".repeat(many / 2)}}`],
    ["fractions", (many: number) => `[${".5,".repeat(many)}1]`],
    ["negative fractions", (many: number) => `[${"-.5,".repeat(many)}1]`],
    ["plus signs", (many: number) => `[${"+1,".repeat(many)}1]`],
    ["non-breaking spaces", (many: number) => `[1]${NBSP.repeat(many)}`],
    [
      "a byte order mark, a fence and a semicolon",
      (many: number) => `${BOM}\`\`\`\n[${".5,".repeat(many - 4)}1];\n\`\`\``,
    ],
  ])(
    "counts %s",
    (name, build) => {
      expect(findRepairLimitBreach(build(count + 1))?.limit).toBe("changes");
      const allowed = name.includes("equals") ? count - 3 : count - 1;
      expect(findRepairLimitBreach(build(allowed))).toBeNull();
    },
    30_000,
  );

  it("finds the errors in front of the limit in a code fence", () => {
    const { diagnostics } = validate(`\`\`\`json\n[${".5,".repeat(count)}1]\n\`\`\``);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((error) => error.repairState === "manual")).toBe(true);
  }, 30_000);
});

describe("long input", () => {
  const TEN_MB = 10 * 1024 * 1024;

  // Built in the test: a failed one would print its 10 MB.
  it.each([
    ["a name", () => `{${"a".repeat(TEN_MB)}:1}`],
    ["a name of astral letters", () => `{${"\u{10000}".repeat(TEN_MB / 2)}:1}`],
    ["a number", () => `[+${"1".repeat(TEN_MB)}]`],
    ["a fraction", () => `[.${"1".repeat(TEN_MB)}]`],
    ["space in a fence", () => `\`\`\`\n1${"\n".repeat(TEN_MB)}\n\`\`\``],
  ])(
    "is repaired: %s",
    (_name, build) => {
      const input = build();

      expect(safe(input).edits.length).toBeLessThanOrEqual(2);
      expect(validate(input).eligibility.isEligible).toBe(true);
    },
    30_000,
  );
});
