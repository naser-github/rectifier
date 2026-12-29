/**
 * A separator or closer that was typed just inside the quotes, as in `{"age:" 30}`.
 * Adding the same character beside the text gives JSON, but likely not the data that
 * was meant. So no repair does it.
 */
import { describe, expect, it } from "vitest";

import type { SyntaxEdit, SyntaxEditKind } from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

const checkInput = (text: string) => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "check",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  const { diagnostics, eligibility } = response;
  return { diagnostics, isEligible: eligibility.isEligible };
};

const expectManual = (input: string): void => {
  expect([input, analyzeJsonRepair(input).kind]).toEqual([input, "manual"]);
  const { diagnostics, isEligible } = checkInput(input);
  expect([input, isEligible]).toEqual([input, false]);
  expect(diagnostics.length).toBeGreaterThan(0);
  for (const { repairState } of diagnostics) {
    expect([input, repairState]).not.toEqual([input, "eligible"]);
    expect([input, repairState]).not.toEqual([input, "likely"]);
  }
};

const expectRepaired = (input: string, repaired: string, kind = "safe"): void => {
  const analysis = analyzeJsonRepair(input);
  expect([input, analysis.kind]).toEqual([input, kind]);
  if (analysis.kind !== "safe" && analysis.kind !== "likely") return;
  expect(analysis.candidate.repairedText).toBe(repaired);
  const { diagnostics, isEligible } = checkInput(input);
  expect(isEligible).toBe(true);
  for (const { repairState } of diagnostics) {
    expect(["eligible", "likely"]).toContain(repairState);
  }
};

describe("a character of structure just inside the quotes, where it is missing", () => {
  it.each([
    // From the review.
    '{"age:" 30}',
    '{"lat:" -1.5, "lng:" 3.2}',
    '{"items:" [1, 2], "n": 1}',
    '["red," "green," "blue"]',
    '{"a":"x," "b":1}',
    '{"a":1 ",b":2}',
    '{"city": "Dhaka}"',
    '["a","b]"',
    // A comma, on both sides of a text.
    '["a," 1]',
    '[1 ",a"]',
    '[[1] ",a"]',
    '["a," {"b":1}]',
    '{"a":[1] ",b":2}',
    // A colon, on both sides.
    '{"a:" {"b":1}}',
    '{"a" ":b"}',
    '{"a" ": b", "c":1}',
    '{"a:" "b"}',
    // A closer behind the text, at the end or in front of an outer closer.
    '{"a":["b]"}',
    '[{"a":"b}"]',
    '{"a":["b]","c":1}',
    '{"a":["b]" "c":1}',
    '[["a","b]",1]',
    '{"a":{"b":"c}","d":1}',
    // A closer in front of the text.
    '{"a":[1 "],b":2}',
    '[{"a":1 "},b"]',
    // The missing closer stands behind others of its kind.
    '{"a":{"b":"c}"}',
    '[["a","b]"]',
    '[[["a","b]"]]',
    '[["b]",]',
    // All closers that one place needs count.
    '{"a":[{"b":"[x]"',
    // Only one of the places for the closer is beside such a text, or makes it a name.
    '[["a","b]"],["c","d]",1]',
    '[{"x":1,"a," 2',
    '{"k":[1, "b:" 2}',
    '[{"a":[1,"k" {"b":"x}"}]',
  ])("asks for manual editing: %s", expectManual);

  it.each([
    ["spaces", '{"age: " 30}'],
    ["a tab and a line break as escapes", '{"age:\\t\\n" 30}'],
    ["a space as a long escape", '{"age:\\u0020" 30}'],
    ["a raw tab", '{"age:\t" 30}'],
    ["spaces in front", '{"a":1 " ,b":2}'],
    ["an escaped line break in front", '{"a":1 "\\n,b":2}'],
    ["a non-breaking space", '{"age:\u00a0" 30}'],
    ["an escaped comma", '["a\\u002c" 1]'],
    ["an escaped comma in front", '[1 "\\u002Ca"]'],
    ["an escaped colon", '{"age\\u003A" 30}'],
    ["an escaped bracket", '["a","b\\u005d"'],
    ["an escaped brace", '{"a":"b\\u007D"'],
    ["an escaped backslash and an escaped colon", '{"a\\\\\\u003a" 1}'],
    ["a full-width comma", '["a，" 1]'],
    ["a full-width comma in front", '[1 "，a"]'],
    ["a full-width colon", '{"age：" 30}'],
    ["a full-width bracket", '["a","b］"'],
    ["a full-width brace", '{"a":"b｝"'],
    ["an escaped full-width colon", '{"age\\uff1a" 30}'],
    ["a small colon", '{"age﹕" 30}'],
    ["nothing else in the text", '{":" 1}'],
    ["nothing but the comma", '["a" "," "b"]'],
  ])("also with %s", (_name, input) => {
    expectManual(input);
  });

  it.each([
    [
      "single quotes",
      ["{'age:' 30}", "['a,' 1]", "[1 ',a']", "['a','b]'", "{'a':'b}'"],
    ],
    ["curly quotes", ["{“age:” 30}", "[“a,” 1]", "[1 “,a”]", "[“a”,“b]”", "{“a”:“b}”"]],
    [
      "curly single quotes",
      ["{‘age:’ 30}", "[‘a,’ 1]", "[1 ‘,a’]", "[‘a’,‘b]’", "{‘a’:‘b}’"],
    ],
    ["backticks", ["{`age:` 30}", "[`a,` 1]", "[1 `,a`]", "[`a`,`b]`", "{`a`:`b}`"]],
  ])("also in %s", (_name, inputs) => {
    for (const input of inputs) expectManual(input);
  });

  it.each([
    ["a trailing comma", '{"age:" 30,}'],
    ["another missing comma", '{"age:" 30 "b":1}'],
    ["a missing closer elsewhere", '{"age:" 30, "b":[1}'],
    ["a wrong separator", '{"a"=1, "b:" 2}'],
    ["a name without quotes", '{a:1, "b:" 2}'],
    ["a number form", '{"a":.5, "b:" 2}'],
    ["a code fence", '```json\n{"age:" 30}\n```'],
    ["a semicolon at the end", '{"a:" 1};'],
    ["a comment", '{"a:" 1} // x'],
    ["a comment and a closer", '["a", /* x */ "b,", 1 "c,"  2]'],
    ["a Python word", '{"a:" True}'],
    ["a text without its closing quote", '{"a:" 1, "b": "x\n}'],
    ["a name without its closing quote", '{"b: "x", "a:" 1}'],
    ["several documents", '{"a:" 1}\n{"b": 2}'],
    ["missing outer braces", '"a":1, "b:" 2'],
  ])("also together with %s", (_name, input) => {
    expectManual(input);
  });

  it.each([
    // Both choices of a pair, and of a second last value.
    '"a:" 1',
    '"a," 1',
    '"a" ":1"',
    '"a" ",b"',
    '"a" "b}"',
    '"a" "b]"',
    '{"a":"x," 1}',
    '{"a":1 ",x"}',
    '{"a":1 "x]"}',
    // Outer braces, and a list around documents.
    '"a":1,"b":"c}"',
    '"a":1,"b":{"c":"d}"}',
    '["a"]\n["b]"]',
  ])("offers no choice and no likely repair either: %s", expectManual);
});

describe("other characters at the edge of a text", () => {
  it.each([
    ['{"time": "10:30" "b":1}', '{"time": "10:30", "b":1}'],
    ['{"a:b" 1}', '{"a:b": 1}'],
    ['["a,b" "c"]', '["a,b", "c"]'],
    // The edge has another character than the missing one.
    ['["a:" "b"]', '["a:", "b"]'],
    ['["a;" "b"]', '["a;", "b"]'],
    ['["a]" "b"]', '["a]", "b"]'],
    ['["a","b,"', '["a","b,"]'],
    ['["a","b}"', '["a","b}"]'],
    ['{"a":"b]"', '{"a":"b]"}'],
    ['{"a," 1}', '{"a,": 1}'],
    ['{"a.": 1 "b":2}', '{"a.": 1, "b":2}'],
    ["['a:' 'b']", '["a:", "b"]'],
    // The same character, but at the other edge or beside another place.
    ['[",a" "b"]', '[",a", "b"]'],
    ['["a" "b,"]', '["a", "b,"]'],
    ['{":a" 1}', '{":a": 1}'],
    ['["]a","b"', '["]a","b"]'],
    ['["a,", 1 2]', '["a,", 1, 2]'],
    ['["a]", 1', '["a]", 1]'],
    ['{"a:": 1 "b":2}', '{"a:": 1, "b":2}'],
    // A closer of the other kind stands between, so it cannot come from the text.
    ['{"a":["b}"]', '{"a":["b}"]}'],
    ['[{"a":"b]"}', '[{"a":"b]"}]'],
    // Nothing is missing: the comma is only written in another way.
    ['["a,"; "b"]', '["a,", "b"]'],
    ['{"a:"= 1}', '{"a:": 1}'],
    ['["a,", 1,]', '["a,", 1]'],
    ["['a]', 'b,']", '["a]", "b,"]'],
    // Not that character after all: `\\` is a backslash, and `u002c` is text.
    ['["a\\\\u002c" 1]', '["a\\\\u002c", 1]'],
    ['{"a\\\\n" 1}', '{"a\\\\n": 1}'],
    ['["" ""]', '["", ""]'],
    ['["  " 1]', '["  ", 1]'],
  ])("stays safe: %s", (input, repaired) => {
    expectRepaired(input, repaired);
  });

  it.each([
    ['{"a":"[x]"}\n{"a":"[y]"}', '[{"a":"[x]"},\n{"a":"[y]"}]'],
    ['"a":"x:","b":"y,"', '{"a":"x:","b":"y,"}'],
    ['["a:" True]', '["a:", true]'],
  ])("stays likely: %s", (input, repaired) => {
    expectRepaired(input, repaired, "likely");
  });

  it("keeps the choice of a pair", () => {
    expect(analyzeJsonRepair('"a;" 1').kind).toBe("ambiguous");
    expect(analyzeJsonRepair('{"a":"10:30" 1}').kind).toBe("ambiguous");
  });
});

describe("the error list", () => {
  it.each([
    ['{"age:" 30}', "A colon may stand inside the quotes here."],
    ['["a," 1]', "A comma may stand inside the quotes here."],
    ['["a","b]"', "A closing bracket or brace may stand inside the quotes here."],
    ['{"a":["b]"}', "A closing bracket or brace may stand inside the quotes here."],
  ])("says where the character may be: %s", (input, message) => {
    const { diagnostics } = checkInput(input);
    expect(diagnostics.map((error) => [error.message, error.repairState])).toEqual([
      [message, "manual"],
    ]);
  });

  it("goes on behind it", () => {
    const { diagnostics } = checkInput('{"a:" 1, "b:" 2, "c":[1,]}');
    expect(diagnostics.map(({ code }) => code)).toEqual([
      "json.missing-colon",
      "json.missing-colon",
      "json.trailing-comma",
    ]);
  });
});

type Splice = readonly [
  start: number,
  end: number,
  replacement: string,
  ...kinds: SyntaxEditKind[],
];

const verify = (input: string, splices: readonly Splice[]) => {
  const edits = splices.map(
    ([startOffset, endOffset, replacement, ...kinds]): SyntaxEdit => ({
      endOffset,
      kinds,
      replacement,
      startOffset,
      type:
        startOffset === endOffset
          ? "insert"
          : replacement === ""
            ? "remove"
            : "replace",
    }),
  );
  return verifyRepairCandidate(input, applySyntaxEdits(input, edits), edits);
};

describe("the verifier, for a repair that writes it beside the text", () => {
  const comma = (at: number): Splice => [at, at, ",", "missing-comma"];
  const colon = (at: number): Splice => [at, at, ":", "missing-colon"];
  const closer = (at: number, text: string): Splice => [
    at,
    at,
    text,
    "missing-closing-delimiter",
  ];

  it.each<readonly [input: string, splices: readonly Splice[]]>([
    ['["a," 1]', [comma(5)]],
    ['[1 ",a"]', [comma(2)]],
    ['["a, " 1]', [comma(6)]],
    ['["a\\u002c" 1]', [comma(10)]],
    ['["a，" 1]', [comma(5)]],
    ['["a,\\n" 1]', [comma(7)]],
    ['{"a:" 1}', [colon(5)]],
    ['{"a" ":b"}', [colon(4)]],
    ['{"a：" 1}', [colon(5)]],
    ['["b]"', [closer(5, "]")]],
    ['{"a":"b}"', [closer(9, "}")]],
    ['{"a":"b\\u007d"', [closer(14, "}")]],
    ['{"a":{"b":"c}"}', [closer(15, "}")]],
    ['[["b]"]', [closer(7, "]")]],
    ['{"a":["b]"}', [[10, 10, "]", "missing-inner-delimiter"]]],
    [
      '{"a":["b]" "c":1}',
      [[10, 10, "],", "missing-closing-delimiter", "missing-comma"]],
    ],
    [
      '{"a":["b," "c":1}',
      [[10, 10, "],", "missing-closing-delimiter", "missing-comma"]],
    ],
    ['{"a":[1 "],b":2}', [[7, 7, "],", "missing-closing-delimiter", "missing-comma"]]],
    [
      "['a,' 1]",
      [
        [1, 2, '"', "single-quote-delimiters"],
        [4, 5, '"', "single-quote-delimiters"],
        comma(5),
      ],
    ],
    [
      '"a:" 1',
      [
        [0, 0, "{", "pair-to-object"],
        [4, 4, ":", "pair-to-object"],
        [6, 6, "}", "pair-to-object"],
      ],
    ],
    [
      '"a" "b]"',
      [
        [0, 0, "[", "pair-to-array"],
        [3, 3, ",", "pair-to-array"],
        [8, 8, "]", "pair-to-array"],
      ],
    ],
    [
      '{"a":1 "b]"}',
      [
        [0, 0, "[", "object-and-value-to-array"],
        [6, 6, "},", "object-and-value-to-array"],
        [11, 12, "]", "object-and-value-to-array"],
      ],
    ],
  ])("rejects a forged repair of %s", (input, splices) => {
    expect(verify(input, splices)).toEqual({
      dataPreserved: false,
      reason: "separator-may-stand-in-text",
      result: "rejected",
    });
  });

  it("rejects outer braces beside such a text", () => {
    const input = '"a":"b}"';
    const kinds = ["missing-outer-braces"] as const;
    const edits: readonly SyntaxEdit[] = [
      { endOffset: 0, kinds, replacement: "{", startOffset: 0, type: "insert" },
      { endOffset: 8, kinds, replacement: "}", startOffset: 8, type: "insert" },
    ];
    expect(
      verifyRepairCandidate(input, applySyntaxEdits(input, edits), edits, [
        { endOffset: 8, kind: "missing-outer-braces", startOffset: 0 },
      ]),
    ).toMatchObject({ reason: "separator-may-stand-in-text", result: "rejected" });
  });

  it.each<readonly [input: string, splices: readonly Splice[]]>([
    ['["a:" 1]', [comma(5)]],
    ['[",a" 1]', [comma(5)]],
    ['["a\\\\u002c" 1]', [comma(11)]],
    ['{"a," 1}', [colon(5)]],
    ['{"a":["b}"]', [closer(11, "}")]],
    ['["a,"; 1]', [[5, 6, ",", "wrong-comma"]]],
    ['{"a:"=1}', [[5, 6, ":", "wrong-colon"]]],
  ])("accepts %s", (input, splices) => {
    expect(verify(input, splices).result).toBe("verified");
  });
});
