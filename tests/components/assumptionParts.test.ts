import { describe, expect, it } from "vitest";

import { showHidden, textAfter } from "../../src/components/errors/assumptionParts";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";

describe("textAfter", () => {
  it.each<[string, readonly string[]]>([
    ['{"a":1}\n{"a":2}', ['[{"a":1},\n{"a":2}]']],
    ["\ufeff [None]\n['b'] ;\n", ['[[null],\n["b"]]', "null"]],
    [
      '```json\n"a": "x,\n"b: "y",\n"c": {d:1,};\n```',
      ['{"a": "x",\n"b": "y",\n"c": {"d":1}}', '"x"', '"b"'],
    ],
    ['\u00a0"a":1\u00a0', ['{"a":1}']],
  ])("shows what each assumption of %j becomes", (input, expected) => {
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "likely") throw new Error(analysis.kind);
    const { candidate } = analysis;
    expect(
      candidate.assumptions.map((assumption) =>
        textAfter(input, candidate, assumption),
      ),
    ).toEqual(expected);
  });

  it.each([10, 5_000])("shows a text with %i line breaks in it", (count) => {
    // A comma is missing on both sides of it, which is not part of the assumption.
    const input = `[None "${"a\n".repeat(count)}" 1 "b\n"]`;
    const analysis = analyzeJsonRepair(input);

    if (analysis.kind !== "likely") throw new Error(analysis.kind);
    const { candidate } = analysis;
    expect(
      candidate.assumptions.map((assumption) =>
        textAfter(input, candidate, assumption),
      ),
    ).toEqual(["null", `"${"a\\n".repeat(count)}"`, '"b\\n"']);
  });
});

describe("showHidden", () => {
  it.each([
    ["spaces between words", "a b  c", "a b  c"],
    ["spaces at both ends", " a  ", "␠a␠␠"],
    ["only spaces", "   ", "␠␠␠"],
    ["spaces beside quotes", `x "  a ' b"`, `x␠"␠␠a␠'␠b"`],
    ["spaces beside line breaks", "a \n b\r\n c", "a␠↵\n␠b↵\n␠c"],
    ["a tab and a non-breaking space", "a\tb\u00a0c", "a⇥b⍽c"],
  ])("shows %s", (_name, text, shown) => {
    expect(showHidden(text)).toBe(shown);
  });

  it("leaves emoji and letters whole that are joined or varied", () => {
    const text = "\u{1f468}\u200d\u{1f469} \u2764\ufe0f \u0995\u09cd\u200c\u09b7";
    expect(showHidden(text)).toBe(text);
  });

  it.each([
    "\u0000",
    "\u0085",
    "\u00ad",
    "\u061c",
    "\u1680",
    "\u180e",
    "\u2003",
    "\u200b",
    "\u2028",
    "\u202e",
    "\u202f",
    "\u205f",
    "\u2069",
    "\u2800",
    "\u3000",
    "\u3164",
  ])("names the invisible character %j", (char) => {
    const code = char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
    expect(showHidden(`a${char}b`)).toBe(`a[U+${code}]b`);
  });

  it("reads a long run of spaces once", () => {
    const text = `/*x${" ".repeat(200_000)}x*/`;
    const start = performance.now();
    expect(showHidden(text)).toBe(text);
    // Trying again from each space took 12 seconds for half as many.
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
