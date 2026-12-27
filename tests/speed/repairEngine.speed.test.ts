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
