import { describe, expect, it } from "vitest";

import type { RepairCandidate } from "../../src/domain/repair";
import {
  analyzeJsonRepair,
  classifyRepairEligibility,
} from "../../src/engine/repair/analyzeJson";

const safe = (input: string): RepairCandidate => {
  const result = analyzeJsonRepair(input);
  if (result.kind !== "safe") throw new Error(`${input} is ${result.kind}`);
  return result.candidate;
};

const choices = (input: string): readonly RepairCandidate[] => {
  const result = analyzeJsonRepair(input);
  if (result.kind !== "ambiguous") throw new Error(`${input} is ${result.kind}`);
  return result.choices;
};

const texts = (input: string): readonly string[] =>
  choices(input).map((choice) => choice.repairedText);

/** Data tokens, spelled as written, in order. */
const data = (text: string): readonly string[] =>
  (text.match(/"[^"]*"|'[^']*'|[^\s{}[\]:,"']+/gu) ?? []).map((token) =>
    token.replace(/^['"]|['"]$/gu, ""),
  );

describe.each([
  ["single quotes and a trailing comma", "{'a':1,}", '{"a":1}'],
  ["two missing commas", '{"a":1 "b":2 "c":3}', '{"a":1, "b":2, "c":3}'],
  ["array items", "[1 2]", "[1, 2]"],
  ["array strings", '["a" "b"]', '["a", "b"]'],
  ["objects in an array", '[{"a":1} {"a":2}]', '[{"a":1}, {"a":2}]'],
  ["touching key", '{"a":"x""b":2}', '{"a":"x","b":2}'],
  ["touching objects", '[{"a":1}{"a":2}]', '[{"a":1},{"a":2}]'],
  ["after an array", '{"a":[1] "b":2}', '{"a":[1], "b":2}'],
  ["after an object", '{"a":{} "b":2}', '{"a":{}, "b":2}'],
  ["arrays in an array", "[[1] [2]]", "[[1], [2]]"],
  ["missing colon", '{"a" {"b" 2}}', '{"a": {"b": 2}}'],
  ["several closers", '{"a":[{"b":true', '{"a":[{"b":true}]}'],
  ["closer after closed children", '[{"a":1},{"a":2}', '[{"a":1},{"a":2}]'],
  ["unclosed object holding an array", '{"a":[1,2]', '{"a":[1,2]}'],
])("safe: %s", (_name, input, expected) => {
  it("has one verified repair that keeps every data token", () => {
    const candidate = safe(input);

    expect(candidate.repairedText).toBe(expected);
    expect(candidate.verification.result).toBe("verified");
    expect(data(candidate.repairedText)).toEqual(data(input));
  });

  it("is eligible whatever the diagnostic code is", () => {
    for (const diagnosticCode of [
      "json.end-of-file-expected",
      "json.value-expected",
      "json.invalid-symbol",
    ]) {
      expect(classifyRepairEligibility({ diagnosticCode, input }).isEligible).toBe(
        true,
      );
    }
  });
});

describe("a closer that could be in more than one place", () => {
  it.each([
    ["[[1,2]", ["[[1,2]]", "[[1],2]"]],
    ["[[1 2]", ["[[1, 2]]", "[[1], 2]"]],
    ['{"a":{"b":1,"c":2}', ['{"a":{"b":1,"c":2}}', '{"a":{"b":1},"c":2}']],
    ["[[1,2],[3,4]", ["[[1,2],[3,4]]", "[[1,2],[3],4]"]],
    ['{"k":[{"a":1,"b":2}', ['{"k":[{"a":1,"b":2}]}', '{"k":[{"a":1}],"b":2}']],
  ])("offers choices for %s", (input, expected) => {
    expect([...texts(input)].sort()).toEqual([...expected].sort());
  });

  it("gives every choice its own id and summary", () => {
    const list = choices("[[1,2,3]");

    expect(list).toHaveLength(3);
    expect(new Set(list.map((choice) => choice.id)).size).toBe(3);
    expect(new Set(list.map((choice) => choice.summary)).size).toBe(3);
  });

  it.each([
    `[[${"1,".repeat(50)}1]`,
    `${"[".repeat(60)}1,2${"]".repeat(20)}`,
    `[[${"1,".repeat(100_000)}1]`,
  ])(
    "asks for manual editing when there are too many places (%#)",
    (input) => {
      expect(analyzeJsonRepair(input).kind).toBe("manual");
    },
    5_000,
  );

  it("stays safe for a deep cut file with one place per closer", () => {
    const input = `${"[".repeat(20_000)}1`;

    expect(analyzeJsonRepair(input).kind).toBe("safe");
  }, 5_000);
});

describe("two values with no structure", () => {
  it.each([
    ['"name" "John"', ['{"name": "John"}', '["name", "John"]']],
    ["'name' 5", ['{"name": 5}', '["name", 5]']],
  ])("offers an object or an array for %s", (input, expected) => {
    expect(texts(input)).toEqual(expected);
  });

  it.each(["1 2", '1 "a"', '"a" "b" "c"', '"a""b"', '"a" {}'])(
    "stays manual: %s",
    (input) => {
      expect(analyzeJsonRepair(input).kind).toBe("manual");
    },
  );
});

describe("one candidate is not proof of one meaning", () => {
  it.each([
    "{'jhon'}",
    '{"o":{"a":1 2}}',
    '{"a":1 2,"b":3}',
    '{"a":1 "b" 2}',
    '["a""b"]',
    '{"a""b"}',
    "['a\"b']",
    "['a\\'b']",
    '["a\tb" "c"]',
    '{"a" "b":1}',
    "[1,,2]",
    "[1 ,]]",
    '{"a":1]',
  ])("stays manual: %s", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
  });
});

describe("cut-file warning", () => {
  it.each(['{"a":1', "[12", '{"a":[1 2', "['x'"])("is set for %s", (input) => {
    expect(safe(input).warning).toBe("cut-file");
  });

  it.each(["{'a':1,}", "[1 2]", '{"a" 1}'])("is not set for %s", (input) => {
    expect(safe(input).warning).toBeUndefined();
  });

  it("is set only on the choice that adds a closer at the end", () => {
    const warned = choices("[[1,2]").filter((choice) => choice.warning === "cut-file");

    expect(warned.map((choice) => choice.repairedText)).toEqual(["[[1,2]]"]);
  });

  it("never closes a string", () => {
    for (const input of ['["abc', "['abc", '{"a":"b']) {
      expect(analyzeJsonRepair(input).kind, input).toBe("manual");
    }
  });
});

describe("4,000 trailing commas", () => {
  it("are all fixed", () => {
    const input = `[${Array.from({ length: 4_000 }, () => '{"a":1,}').join(",")}]`;
    const candidate = safe(input);

    expect(candidate.edits).toHaveLength(4_000);
    expect(candidate.repairedText).toBe(
      `[${Array.from({ length: 4_000 }, () => '{"a":1}').join(",")}]`,
    );
  });
});
