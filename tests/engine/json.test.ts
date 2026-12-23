import { describe, expect, it } from "vitest";

import { formatJsonText } from "../../src/engine/json/format";
import { readJson } from "../../src/engine/json/reader";

describe("readJson", () => {
  it.each([
    "",
    " ",
    "{",
    "[1,]",
    '{"a":1,}',
    "01",
    "1.",
    ".5",
    "+1",
    "-",
    "1e",
    "tru",
    "truex",
    "1 2",
    "{a:1}",
    "'a'",
    '"a\nb"',
    '"\\x"',
    '"\\u12"',
    '"open',
    "[1}",
    '{"a" 1}',
    "// c\n1",
    "\u00a01",
  ])("refuses %j, like JSON.parse", (text) => {
    expect(() => JSON.parse(text) as unknown).toThrow();
    expect(readJson(text).ok).toBe(false);
  });

  it("keeps duplicate keys, key order and source text", () => {
    const read = readJson('{"b":1.0,"10":"\\/","b":[]}');

    expect(read).toEqual({
      ok: true,
      root: {
        kind: "object",
        members: [
          { key: "b", keySource: '"b"', value: { kind: "number", source: "1.0" } },
          { key: "10", keySource: '"10"', value: { kind: "string", source: '"\\/"' } },
          { key: "b", keySource: '"b"', value: { kind: "array", items: [] } },
        ],
      },
    });
  });

  it("reads 100,000 levels without recursion", () => {
    expect(readJson("[".repeat(100_000) + "]".repeat(100_000)).ok).toBe(true);
  });
});

describe("formatJsonText output limit", () => {
  it("allows output of exactly the limit and refuses one byte more", () => {
    const text = '["é€😀"]';
    const bytes = new TextEncoder().encode('[\n  "é€😀"\n]').byteLength;

    expect(formatJsonText(text, "beautify", bytes).kind).toBe("formatted");
    expect(formatJsonText(text, "beautify", bytes - 1).kind).toBe("output-too-large");
  });
});
