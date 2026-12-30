import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createOriginalReader,
  createSourceReader,
  findFenceLines,
  jsonNumberOf,
} from "../../src/engine/repair/sourceReader";

/** Each piece as its kind and its source. */
const read = (
  text: string,
  createReader: typeof createSourceReader = createSourceReader,
): readonly string[] => {
  const reader = createReader(text);
  const pieces: string[] = [];
  for (let piece = reader(); piece !== null; piece = reader()) {
    pieces.push(`${piece.kind} ${text.slice(piece.startOffset, piece.endOffset)}`);
  }
  return pieces;
};

describe("the reader of the verifier", () => {
  it("reads structure and values, and steps over spaces", () => {
    expect(read('{ "a" :\t[1,\r\n-2.5e+3 , true,false,null] }')).toEqual([
      "{ {",
      'string "a"',
      ": :",
      "[ [",
      "number 1",
      ", ,",
      "number -2.5e+3",
      ", ,",
      "literal true",
      ", ,",
      "literal false",
      ", ,",
      "literal null",
      "] ]",
      "} }",
    ]);
  });

  it.each(['"a"', "'a'", '""', "''", '"a\\"b"', "'a\\'b'", `'a"b'`, `"a'b"`, '"\\\\"'])(
    "reads one text: %s",
    (text) => {
      expect(read(text)).toEqual([`string ${text}`]);
      expect(read(`${text}1`)).toEqual([`string ${text}`, "number 1"]);
    },
  );

  it.each(["“a b”", "‘a’", "`a`", "“”", "``", `“a", 'b”`, "“it’s”", "‘\\n\t’"])(
    "reads one text in other quotes: %s",
    (text) => {
      expect(read(text)).toEqual([`string ${text}`]);
      for (const after of [",", ":", ";", "=", "]", "}", "[", "{", " 1", "\n"]) {
        expect(read(`${text}${after}`)[0]).toBe(`string ${text}`);
      }
    },
  );

  it("never reads a text in other quotes over a line break", () => {
    expect(read("“a\nb”")).toEqual(["broken “a", "broken b”"]);
  });

  it.each(['"a', "'", '"a\\"', '"\\'])(
    "a text without its end is broken: %s",
    (text) => {
      expect(read(text)).toEqual([`broken ${text}`]);
    },
  );

  it.each(["0", "-0", "10", "0.5", "1.25", "1e5", "1E-5", "1.5e+10"])(
    "reads one number: %s",
    (text) => {
      expect(read(text)).toEqual([`number ${text}`]);
      expect(read(`${text}"a"`)).toEqual([`number ${text}`, 'string "a"']);
    },
  );

  it.each([
    "01",
    "-",
    "-a",
    "1.",
    ".5",
    "+1",
    "1e",
    "1e+",
    "1.e5",
    "1-2",
    "1_000",
    "0x1F",
    "1a",
    "1@",
    "1é",
    "True",
    "nullx",
    "truefalse",
    "NaN",
    "@",
    "“a",
    "“a’",
    "„a”",
    "”a”",
    "“a”b",
    "“a”“b”",
    "‘it’s’",
    "`",
    "```",
    "\u00a0",
    "\ufeff",
    "\u2028",
    "\v",
    "\u{1f600}",
    ">",
    "/",
  ])("never reads a value or a space from %j", (text) => {
    for (const inside of [text, ` ${text} `, `1 ${text}`]) {
      expect(read(inside).at(-1)).toBe(`broken ${text}`);
    }
  });

  it("reads what may stand in place of a colon or a comma", () => {
    expect(read('{"a"=1;"b"=>true;c=>=2}')).toEqual([
      "{ {",
      'string "a"',
      "= =",
      "number 1",
      "; ;",
      'string "b"',
      "= =>",
      "literal true",
      "; ;",
      "broken c",
      "= =>",
      "= =",
      "number 2",
      "} }",
    ]);
  });

  it("reads a comment as one piece, up to its own end", () => {
    expect(read('1// "a", 2\n3')).toEqual([
      "number 1",
      'comment // "a", 2',
      "number 3",
    ]);
    expect(read("1 # 'a\r3")).toEqual(["number 1", "comment # 'a", "number 3"]);
    expect(read("1/* 2\n // */3")).toEqual([
      "number 1",
      "comment /* 2\n // */",
      "number 3",
    ]);
    expect(read('["// a", "# b", "/* c"]')).not.toContain("comment");
  });

  it.each(["/* a", "/*/", "/* a *"])(
    "a comment without its end is broken: %s",
    (text) => {
      expect(read(text)).toEqual([`broken ${text}`]);
    },
  );

  it("reads long values", () => {
    const long = "9".repeat(3_000_000);

    expect(read(`[${long},"${long}"]`)).toHaveLength(5);
  });
});

describe("the reader of an original text", () => {
  const readOriginal = (text: string) => read(text, createOriginalReader);

  it("names what a repair may write in another way", () => {
    expect(readOriginal("{a:.5,$b-1 = -.5e3,_\u00a0:+1.0,é:x}")).toEqual([
      "{ {",
      "bare-name a",
      ": :",
      "loose-number .5",
      ", ,",
      "bare-name $b-1",
      "= =",
      "loose-number -.5e3",
      ", ,",
      "bare-name _",
      ": :",
      "loose-number +1.0",
      ", ,",
      "bare-name é",
      ": :",
      "broken x",
      "} }",
    ]);
  });

  it.each([
    "null",
    "True",
    "NONE",
    "nan",
    "undefined",
    "Infinity",
    "1a",
    "-a",
    "a.b",
    "a@",
  ])("never takes %s for a name", (word) => {
    expect(readOriginal(`${word}:`)[0]).not.toContain("bare-name");
  });

  it.each([
    "+",
    ".",
    "-.",
    "+-1",
    "++1",
    "+.5",
    "+01",
    "5.",
    ".5.5",
    ".e5",
    "+1x",
    "+1e",
    "+NaN",
  ])("never takes %s for a number", (word) => {
    expect(jsonNumberOf(word)).toBeNull();
    expect(readOriginal(word)).toEqual([`broken ${word}`]);
  });

  it("steps over the characters around the values", () => {
    expect(readOriginal("\ufeff```json\n\u00a0\u00a01\u00a0\n```")).toEqual([
      "number 1",
    ]);
    expect(readOriginal("1\ufeff")).toEqual(["broken 1\ufeff"]);
    expect(readOriginal("```js\n1\n```")).toEqual([
      "broken ```js",
      "number 1",
      "broken ```",
    ]);
  });

  it("finds a fence with both of its lines only", () => {
    expect(findFenceLines(" ```json \r\n1\r\n```\n")).toEqual([
      { endOffset: 11, startOffset: 1 },
      { endOffset: 17, startOffset: 12 },
    ]);
    for (const text of [
      "```\n1",
      "1\n```",
      "```\n```",
      "```\n1```",
      "``` 1\n```",
      "````\n1\n````",
      "```\n1\n ```",
      "```\n1\n```.",
    ]) {
      expect(findFenceLines(text), text).toBeNull();
    }
  });
});

/**
 * One mistake must not both create a wrong repair and approve it. The names of
 * the files that the verifier uses, directly or through another file.
 */
describe("the independence of the verifier", () => {
  const filesUsedBy = (file: string, found = new Set<string>()): Set<string> => {
    const source = readFileSync(
      resolve(process.cwd(), "src/engine/repair", `${file}.ts`),
      "utf8",
    );
    for (const [, path = ""] of source.matchAll(/from "([^"]+)"/gu)) {
      if (found.has(path)) continue;
      found.add(path);
      if (path.startsWith("./")) filesUsedBy(path.slice(2), found);
    }
    return found;
  };

  it("shares no code with the search", () => {
    expect([...filesUsedBy("verifyCandidate")].sort()).toEqual([
      "../../domain/repair",
      "./assumptionChecks",
      "./edgeChecks",
      "./editChecks",
      "./fingerprint",
      "./outerAssumption",
      "./sourceReader",
      "./structureChanges",
      "./verifyPlainPropertyWords",
    ]);
  });
});
