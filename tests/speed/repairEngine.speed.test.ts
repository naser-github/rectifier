/** Speed limits: run alone, after the other tests. */
import { describe, expect, it } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";

describe("repair of many places", () => {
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

describe("closers that are missing inside the text", () => {
  it("labels a choice behind 100,000 other closers", () => {
    const input = `[${'{"a":[1},'.repeat(100_000)}{"a":[[1,2]}]`;
    const result = analyzeJsonRepair(input);

    if (result.kind !== "ambiguous") throw new Error(result.kind);
    expect(result.choices.map((choice) => choice.summary)).toEqual([
      "Add ] at line 1, column 900013.",
      "Add ] at line 1, column 900010.",
    ]);
    expect(result.choices.every((choice) => choice.edits.length === 100_001)).toBe(
      true,
    );
  }, 5_000);

  // Every comma of these 10 MB is one more place for each open list.
  it.each([4, 31])(
    "asks for manual editing when %i open lists have millions of places",
    (depth) => {
      const input = `${"[".repeat(depth)}${"0,".repeat(5 * 1024 * 1024 - 20)}0 1`;

      expect(analyzeJsonRepair(input).kind).toBe("manual");
    },
    10_000,
  );
});

describe("large single-quoted input", () => {
  it("is verified in linear time", () => {
    const input = `[${Array.from({ length: 20_000 }, () => "'a'").join(",")}]`;

    expect(analyzeJsonRepair(input).kind).toBe("safe");
  }, 5_000);
});

describe("text with a million characters that need an escape", () => {
  it.each([
    ["tabs", '"', "\t", '"'],
    ["double quotes in single quotes", "'", '"', "'"],
    ["escaped single quotes", "'", "\\'", "'"],
    ["double quotes in curly quotes", "“", '"', "”"],
  ])(
    "is repaired within the limit: %s",
    (_name, open, item, close) => {
      const input = `[${open}${`${item}abcdefgh`.repeat(999_000)}${close}]`;

      expect(analyzeJsonRepair(input).kind).toBe("safe");
    },
    10_000,
  );
});

describe("almost a million values in another form", () => {
  it.each([
    ["names", `{${"abcd:123,".repeat(999_000)}"a":1}`],
    ["numbers", `[${".5678,".repeat(999_000)}1]`],
  ])(
    "is repaired within the limit: %s",
    (_name, input) => {
      expect(analyzeJsonRepair(input).kind).toBe("safe");
    },
    10_000,
  );
});

describe("almost a million assumptions", () => {
  it.each([
    ["comments", `[${"1234/*x*/,".repeat(999_000)}1]`],
    ["comments on their lines", `[${"1234 //x\n,".repeat(940_000)}1]`],
    ["words", `[${"None,     ".repeat(999_000)}1]`],
    ["texts without a quote", `[\n${'"abcdef,\n'.repeat(990_000)}1]`],
    ["names without a quote", `{${'"ab: "cdef",'.repeat(870_000)}"a":1}`],
    ["line breaks in one text", `["${"abcdefgh\n".repeat(999_000)}"]`],
    ["texts with a line break", `[${'"ab\ncde",'.repeat(999_000)}1]`],
  ])(
    "are repaired within the limit: %s",
    (_name, input) => {
      expect(analyzeJsonRepair(input).kind).toBe("likely");
    },
    10_000,
  );
});

describe("large repair", () => {
  it("repairs a large missing-comma object", () => {
    const entries = Array.from(
      { length: 12_000 },
      (_, index) => `"key_${String(index)}":"${"x".repeat(80)}"`,
    );
    const valid = `{${entries.join(",")}}`;
    const commaOffset = valid.indexOf(',"key_');
    const input = valid.slice(0, commaOffset) + valid.slice(commaOffset + 1);

    const result = analyzeJsonRepair(input);

    expect(result.kind).toBe("safe");
  }, 20_000);
});
