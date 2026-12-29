// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createLexemeStore, type LexemeStore } from "../../src/engine/repair/lexemes";
import { addPlainLexemes } from "../../src/engine/repair/plainLexemes";

const read = (
  input: string,
  { limit = input.length, stopAt }: { limit?: number; stopAt?: number } = {},
): { readonly end: number; readonly lexemes: LexemeStore } => {
  const lexemes = createLexemeStore(input.length);
  return { end: addPlainLexemes(input, lexemes, 0, limit, stopAt), lexemes };
};

const textsOf = (input: string, lexemes: LexemeStore): string[] =>
  Array.from({ length: lexemes.length }, (_, index) =>
    input.slice(lexemes.startAt(index), lexemes.endAt(index)),
  );

describe("addPlainLexemes", () => {
  it("reads strict JSON to its end", () => {
    const input = ' {"a\\u0041\\n" : [-0.5e+3, 0, 12,true ,null],\r\n"b":\tfalse} ';
    const { end, lexemes } = read(input);

    expect(end).toBe(input.length);
    expect(textsOf(input, lexemes)).toEqual([
      "{",
      '"a\\u0041\\n"',
      ":",
      "[",
      "-0.5e+3",
      ",",
      "0",
      ",",
      "12",
      ",",
      "true",
      ",",
      "null",
      "]",
      ",",
      '"b"',
      ":",
      "false",
      "}",
    ]);
    expect(lexemes.nextTextOrProblem(0)).toBe(1);
    expect(lexemes.nextTextOrProblem(2)).toBe(15);
    expect(lexemes.nextTextOrProblem(16)).toBe(lexemes.length);
  });

  it.each([
    ["a value behind a value", "[1 ", '"a"]'],
    ["a value that touches a text", '["a"', "1]"],
    ["other quotes", "[", "'a']"],
    ["a bare name", "{", "a:1}"],
    ["a word that JSON does not have", "[", "truex]"],
    ["a word in other letters", "[", "True]"],
    ["a comment", "[1 ", "/* x */]"],
    ["a comment that touches a number", "[", "1/**/]"],
    ["a non-breaking space", "[", "\u00a01]"],
    ["a zero in front", "[", "01]"],
    ["a number without its end", "[", "1.]"],
    ["a number with two signs", "[", "1-2]"],
    ["a plus sign", "[", "+1]"],
    ["a lone minus sign", "[", "-]"],
    ["an unknown escape", "[", '"\\q"]'],
    ["a short Unicode escape", "[", '"\\u12"]'],
    ["a raw tab in a text", "[", '"a\tb"]'],
    ["a line break in a text", "[", '"a\nb"]'],
    ["a text without an end", "[", '"a]'],
    ["a text that ends in an escape", "[", '"a\\'],
  ])("stops in front of %s", (_name, plain, rest) => {
    expect(read(plain + rest).end).toBe(plain.length);
  });

  it("stops at an unclear text and in front of the limit", () => {
    expect(read('["a","b"]', { stopAt: 5 }).end).toBe(5);
    expect(read('["a","bcd"]', { limit: 7 }).end).toBe(5);
    expect(read("[1,234]", { limit: 5 }).end).toBe(3);
  });

  it("does not look for the end of a number behind other characters", () => {
    const input = "1;".repeat(400_000);
    const start = performance.now();
    const { end, lexemes } = read(input);
    // Each number would look through all that follow it.
    for (let offset = 0; offset < input.length; offset += 2) {
      addPlainLexemes(input, lexemes, offset, input.length, undefined);
    }
    expect(end).toBe(0);
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

describe("a row of plain items", () => {
  it("ends in front of what is no number or word with its comma", () => {
    const input = '[1,true,"a",{"b":3},4,5]';
    const { lexemes } = read(input);
    const rowFrom = (text: string): string | undefined => {
      const index = textsOf(input, lexemes).indexOf(text);
      return textsOf(input, lexemes)[lexemes.endOfScalarItems(index)];
    };

    expect(rowFrom("1")).toBe('"a"');
    expect(rowFrom("true")).toBe('"a"');
    expect(rowFrom('"a"')).toBe('"a"');
    expect(rowFrom("3")).toBe("3");
    expect(rowFrom("4")).toBe("5");
    expect(rowFrom("5")).toBe("5");
  });

  it("goes on behind the end of a block of the list", () => {
    const { lexemes } = read(`[${"0,".repeat(300_000)}0]`);
    expect(lexemes.endOfScalarItems(1)).toBe(600_001);
    expect(lexemes.nextTextOrProblem(0)).toBe(lexemes.length);
  });
});
