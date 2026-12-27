/** Text in other quotes, and characters in text that need an escape. */
import { describe, expect, it, vi } from "vitest";

import type { RepairCandidate, SyntaxEdit } from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

const safe = (input: string): RepairCandidate => {
  const result = analyzeJsonRepair(input);
  if (result.kind !== "safe") throw new Error(`${input} is ${result.kind}`);
  return result.candidate;
};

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

const NUL = "\u0000";
const ESCAPE = "\u001b";

/** Input, repaired text, and the value that the user meant. */
const SAFE: readonly (readonly [input: string, repaired: string, value: unknown])[] = [
  // Single quotes
  [`{'a':'it\\'s'}`, `{"a":"it's"}`, { a: "it's" }],
  [`{'a':'say "hi"'}`, `{"a":"say \\"hi\\""}`, { a: 'say "hi"' }],
  [`['"a"']`, `["\\"a\\""]`, ['"a"']],
  [`['a"b']`, `["a\\"b"]`, ['a"b']],
  [`['a\\"b']`, `["a\\"b"]`, ['a"b']],
  [`['a\\",\\"b']`, `["a\\",\\"b"]`, ['a","b']],
  [`['\\\\\\'"\\\\']`, `["\\\\'\\"\\\\"]`, ["\\'\"\\"]],
  [`{'say "x"':1}`, `{"say \\"x\\"":1}`, { 'say "x"': 1 }],
  [`['\\u00e9 \\n "x"']`, `["\\u00e9 \\n \\"x\\""]`, ['é \n "x"']],
  // Inner quotes that surround words
  [`'"hi"'`, `"\\"hi\\""`, '"hi"'],
  [`'say "hi" and "bye"'`, `"say \\"hi\\" and \\"bye\\""`, 'say "hi" and "bye"'],
  [`'5" x 6"'`, `"5\\" x 6\\""`, '5" x 6"'],
  [`'5" 6 x" 7'`, `"5\\" 6 x\\" 7"`, '5" 6 x" 7'],
  [`'a\\" \\"b'`, `"a\\" \\"b"`, 'a" "b'],
  [`'a" \\" "b'`, `"a\\" \\" \\"b"`, 'a" " "b'],
  [`'"1, 2 or 3" x'`, `"\\"1, 2 or 3\\" x"`, '"1, 2 or 3" x'],
  ["'it’s “so” good'", '"it’s “so” good"', "it’s “so” good"],
  ["“rock 'n' roll”", `"rock 'n' roll"`, "rock 'n' roll"],
  // Curly quotes and backticks
  ["{“a”:“b”}", '{"a":"b"}', { a: "b" }],
  ["{‘a’:‘b’}", '{"a":"b"}', { a: "b" }],
  ["{`a`:`b`}", '{"a":"b"}', { a: "b" }],
  ["[“”, ‘’ ,``]", '["", "" ,""]', ["", "", ""]],
  ["[“it’s”]", '["it’s"]', ["it’s"]],
  ["[“it's”]", `["it's"]`, ["it's"]],
  [`[“say "hi" now”]`, `["say \\"hi\\" now"]`, ['say "hi" now']],
  ["[`costs $5 {net}`]", '["costs $5 {net}"]', ["costs $5 {net}"]],
  ["[“a\\n\\\\”]", '["a\\n\\\\"]', ["a\n\\"]],
  // Raw characters
  ['{"a":"x\ty"}', '{"a":"x\\ty"}', { a: "x\ty" }],
  ['["\b\f\t"]', '["\\b\\f\\t"]', ["\b\f\t"]],
  [`["${NUL}${ESCAPE}"]`, '["\\u0000\\u001b"]', [`${NUL}${ESCAPE}`]],
  ['["\\\\\t"]', '["\\\\\\t"]', ["\\\t"]],
  ["['a\tb', “c\td”]", '["a\\tb", "c\\td"]', ["a\tb", "c\td"]],
  // Beside other repairs
  ['["a\tb" "c"]', '["a\\tb", "c"]', ["a\tb", "c"]],
  [`{'a':'it\\'s',}`, `{"a":"it's"}`, { a: "it's" }],
  ["{“a” 1 “b”:2", '{"a": 1, "b":2}', { a: 1, b: 2 }],
  [`{"a":"x"'b"c':2}`, `{"a":"x","b\\"c":2}`, { a: "x", 'b"c': 2 }],
];

describe.each(SAFE)("safe: %j", (input, repaired, value) => {
  it("is repaired and keeps the decoded text", () => {
    const candidate = safe(input);

    expect(candidate.repairedText).toBe(repaired);
    expect(JSON.parse(candidate.repairedText)).toEqual(value);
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

describe("text that stays manual", () => {
  it.each([
    // It may be more than one text.
    `['a","b']`,
    `['a";"b']`,
    `['a" , "b']`,
    `['a"\t:\t"b']`,
    `['a"]["b']`,
    `['a"}{"b']`,
    `['a"=>"b']`,
    `{'a':'x";"admin"="true'}`,
    `{'a':'x","admin":"true'}`,
    `[“a","b”]`,
    `[“a";"b”]`,
    `{“a”:“x","admin":"true”}`,
    `{“a”:“x";"admin"="true”}`,
    '[`a","b`]',
    '[‘a","b’]',
    "[‘a', 'b’]",
    "[“a`, `b”]",
    "[‘a”, “b’]",
    // The same without a separator.
    `['a" "b']`,
    `['a"\t"b']`,
    `['a"\u00a0"b']`,
    `'a""b'`,
    `[“a' "b”]`,
    "[`a\" 'b`]",
    "[“a' 'b”]",
    `['a” "b']`,
    `['a" 1 "b']`,
    `['a" -1.5e3 true\tnull false "b']`,
    `['a"0"b']`,
    `[“a' 1 'b”]`,
    `['x "y" 1 "b']`,
    // Several values with separators between them.
    `['a" 1, 2 "b']`,
    `{'x':'a" 1, true "b'}`,
    `['a" 1;2 "b']`,
    `['a" 1 , [null] "b']`,
    `['a" 1:2, 3=>4 "b']`,
    `[“a" 1, 2 "b”]`,
    `["b“ 1, 2 'c" “a”]`,
    // Any quote beside a separator, also in single quotes.
    "['a’, ‘b']",
    "['a”,“b']",
    "['a`:`b']",
    // A normal text, with nothing between it and a text in other quotes.
    `['a'  "b“,'c"]`,
    `["b“,'c" 'a']`,
    `["b' 1 'c" “a”]`,
    `{'a' "b“,'c"}`,
    `{"a":'x' "b“,'c":1}`,
    `'a'  "b“,'c"`,
    // The end of the text is not clear.
    '{“a":1}',
    '{"a”:1}',
    "{“a’:1}",
    "[‘it’s’]",
    "[“a “b” c”]",
    "[“a “b”, 1]",
    "[„a”]",
    "[„a“]",
    "[”a”]",
    "[“a”b]",
    "[1“a”]",
    "[“a”“b”]",
    // Not plain text.
    "[`${x}`]",
    "[`a\\`b`]",
    "[```]",
    // Escapes
    `["\\q"]`,
    `['\\q']`,
    `[“\\q”]`,
    `["\\'"]`,
    `[“\\'”]`,
    `[“a\\”]`,
    `['\\x41']`,
    `['\\u12']`,
    `["\\u12\t4"]`,
    `["\\\t"]`,
    // Line breaks
    '{"a":"x\ny"}',
    "['x\ny']",
    "['x\r\n\"y\"']",
    '["x\t\ny"]',
    "[“x\ny”]",
    // Text without its end
    `['a"b`,
    '["a\tb',
    "[“a",
  ])("%j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).eligibility.isEligible).toBe(false);
  });
});

describe("the button", () => {
  it.each([
    "{“a”:1}}",
    '{"a\t":1}}',
    "{'a':1}}",
    '[“a”,,"b"]',
    '["a\tb",1}',
    "['a',",
    "['a'}",
    "{'a':}",
    "{“a”}",
  ])("is disabled when no repair can follow the structure: %j", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
    expect(validate(input).eligibility.isEligible).toBe(false);
  });

  it("stays enabled for a lone name in single quotes, which analysis refuses", () => {
    expect(analyzeJsonRepair("{'jhon'}").kind).toBe("manual");
    expect(validate("{'jhon'}").eligibility.isEligible).toBe(true);
  });
});

describe("normal text", () => {
  it("is not in doubt beside a separator, or beside another normal text", () => {
    const text = `"['x', 'y' 'z']"`;

    expect(safe(`{'a': ${text}, 'b': 1}`).repairedText).toBe(`{"a": ${text}, "b": 1}`);
    expect(safe(`[${text} "b"]`).repairedText).toBe(`[${text}, "b"]`);
    expect(safe(`[${text} 1 'b']`).repairedText).toBe(`[${text}, 1, "b"]`);
  });

  it("keeps its curly quotes, backticks and escapes", () => {
    const text = String.raw`"“a” x ‘b’ x \`c\` x 'd' \"e\" \u201c \/"`.replaceAll(
      "\\`",
      "`",
    );

    expect(safe(`[${text},]`).repairedText).toBe(`[${text}]`);
    expect(safe(`{${text} ${text}}`).repairedText).toBe(`{${text}: ${text}}`);
    expect(safe(`[${text} 'x"y']`).repairedText).toBe(`[${text}, "x\\"y"]`);
  });

  it("may hold U+007F and U+2028 as they are", () => {
    expect(safe('["\u007f\u2028",]').repairedText).toBe('["\u007f\u2028"]');
  });
});

describe("the changes", () => {
  const listed = (input: string) =>
    safe(input).edits.map(({ endOffset, kinds, replacement, startOffset }) => [
      ...kinds,
      input.slice(startOffset, endOffset),
      replacement,
    ]);

  it("are named one by one, in the order of the text", () => {
    expect(listed(`['a\\'"\tb']`)).toEqual([
      ["single-quote-delimiters", "'", '"'],
      ["escaped-single-quote", "\\'", "'"],
      ["unescaped-double-quote", '"', '\\"'],
      ["control-character", "\t", "\\t"],
      ["single-quote-delimiters", "'", '"'],
    ]);
    expect(listed("[“a”,]")).toEqual([
      ["other-quote-delimiters", "“", '"'],
      ["other-quote-delimiters", "”", '"'],
      ["trailing-comma", ",", ""],
    ]);
  });

  it("say what they do", () => {
    expect(safe("[“a”]").summary).toBe(
      "Replace curly quotes or backticks around text with JSON double quotes.",
    );
    expect(safe('["a\tb"]').summary).toBe(
      "Write tabs and other control characters in text as JSON escapes.",
    );
    expect(safe(`['a"b']`).summary).toBe(
      "Make 3 syntax changes. No keys or values change.",
    );
  });

  it("say whether the text is written as before", () => {
    const preservation = (input: string) => {
      const { verification } = safe(input);
      return verification.result === "verified" ? verification.preservation : null;
    };

    expect(preservation("{“a”:`b`,'c':1}")).toBe("exact-source");
    expect(preservation(`['a"b']`)).toBe("same-meaning");
    expect(preservation(`['a\\'b']`)).toBe("same-meaning");
    expect(preservation('["a\tb",]')).toBe("same-meaning");
  });

  it("are the same in every choice", () => {
    const texts = (input: string) => {
      const result = analyzeJsonRepair(input);
      if (result.kind !== "ambiguous") throw new Error(result.kind);
      return result.choices.map((choice) => choice.repairedText).sort();
    };

    expect(texts(`'a"b' “c\td”`)).toEqual([`["a\\"b", "c\\td"]`, `{"a\\"b": "c\\td"}`]);
    expect(texts(`{“a”:'it\\'s' "x\ty"}`)).toEqual([
      `[{"a":"it's"}, "x\\ty"]`,
      `{"a":["it's", "x\\ty"]}`,
    ]);
    expect(texts(`[['a"b',“c”]`)).toEqual([`[["a\\"b","c"]]`, `[["a\\"b"],"c"]`]);
  });

  it("do not depend on the size of the text", () => {
    const edits: readonly SyntaxEdit[] = safe(`["${"\t".repeat(300_000)}"]`).edits;

    expect(edits).toHaveLength(300_000);
  });
});
