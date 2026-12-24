/** Step 15: every output is parsed by a real parser and compared. */
import Papa from "papaparse";
import { describe, expect, it } from "vitest";

import { convertToCsv, convertToXml } from "../../src/worker/converters";

const textOf = (result: ReturnType<typeof convertToXml>): string => {
  if (result.kind !== "converted") throw new Error(result.message);
  return result.document.text;
};

const refusal = (result: ReturnType<typeof convertToXml>): string => {
  if (result.kind !== "refused") throw new Error(result.document.text);
  return result.message;
};

/** `[tag, name attribute, text or children]` */
type Xml = [string, string | null, string | Xml[]];

const toTree = (element: Element): Xml => [
  element.tagName,
  element.getAttribute("name"),
  element.children.length === 0
    ? element.textContent
    : Array.from(element.children, toTree),
];

/** jsdom's parser is a strict XML 1.0 parser and reports errors in the document. */
const parseXml = (value: unknown): Xml => {
  const text = textOf(convertToXml(JSON.stringify(value), 1));
  const parsed = new DOMParser().parseFromString(text, "application/xml");
  expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);
  return toTree(parsed.documentElement);
};

const root = (content: string | Xml[]): Xml => ["root", null, content];
const leaf = (tag: string, text = ""): Xml => [tag, null, text];
const item = (name: string | null, content: string | Xml[]): Xml => [
  "item",
  name,
  content,
];

describe("XML output", () => {
  it.each([
    ["a", "a"],
    [42, "42"],
    [false, "false"],
    [null, ""],
    ["", ""],
    [{}, ""],
    [[], ""],
  ])("puts %j into one root element", (value, text) => {
    expect(parseXml(value)).toEqual(root(text));
  });

  it("puts every object in one root, also with several keys or a key `root`", () => {
    expect(parseXml({ a: 1, b: 2 })).toEqual(root([leaf("a", "1"), leaf("b", "2")]));
    expect(parseXml({ root: 1 })).toEqual(root([leaf("root", "1")]));
  });

  it("writes array entries as item elements inside their key", () => {
    expect(parseXml([1, [2, 3], {}])).toEqual(
      root([
        item(null, "1"),
        item(null, [item(null, "2"), item(null, "3")]),
        item(null, ""),
      ]),
    );
    expect(parseXml({ a: [1, 2], e: [], o: {} })).toEqual(
      root([["a", null, [item(null, "1"), item(null, "2")]], leaf("e"), leaf("o")]),
    );
  });

  it.each([
    "a:b",
    'say "hi"',
    "x & <y>",
    "two words",
    " padded ",
    "tab\there",
    "line\nbreak",
    "cr\r\nlf",
    "",
    "10",
    "-a",
    ".a",
    "a>",
    "it's",
  ])("keeps the key %j in a name attribute", (key) => {
    expect(parseXml({ [key]: 1 })).toEqual(root([item(key, "1")]));
    expect(parseXml({ [key]: { [key]: [] } })).toEqual(
      root([item(key, [item(key, "")])]),
    );
  });

  it.each(["a", "_a", "a-b.c1", "é", "名前", "toString", "constructor"])(
    "uses the valid name %j as the element name",
    (key) => {
      expect(parseXml({ [key]: "v" })).toEqual(root([leaf(key, "v")]));
    },
  );

  it("keeps a __proto__ key as an element", () => {
    const text = textOf(convertToXml('{"__proto__":{"a":1}}', 1));
    const parsed = new DOMParser().parseFromString(text, "application/xml");

    expect(toTree(parsed.documentElement)).toEqual(
      root([["__proto__", null, [leaf("a", "1")]]]),
    );
  });

  it.each([
    "quotes \" and ' & <tag> ]]>",
    "  spaces around  ",
    "a\tb\nc\rd\r\ne",
    "   ",
    "&amp; &#9;",
    "emoji 😀",
  ])("keeps the value %j", (value) => {
    expect(parseXml({ v: value })).toEqual(root([leaf("v", value)]));
  });

  it.each([
    ["\u0000", "U+0000"],
    ["\u0008", "U+0008"],
    ["\u001F", "U+001F"],
    ["\uD800", "U+D800"],
    ["\uFFFF", "U+FFFF"],
  ])("refuses the character %j in a value and in a key", (char, code) => {
    for (const value of [{ a: [`x${char}`] }, { a: { [`x${char}`]: 1 } }]) {
      expect(refusal(convertToXml(JSON.stringify(value), 1))).toBe(
        `Cannot convert to XML: XML cannot hold the character ${code}.`,
      );
    }
  });
});

const parseCsv = (value: string): string[][] => {
  const parsed = Papa.parse<string[]>(textOf(convertToCsv(value, 1)), {
    delimiter: ",",
    newline: "\n",
  });
  expect(parsed.errors).toEqual([]);
  return parsed.data;
};

describe("CSV output", () => {
  it("keeps an empty key apart from another column", () => {
    expect(parseCsv('{"":{"x":1},"x":2}')).toEqual([
      [".x", "x"],
      ["1", "2"],
    ]);
    expect(parseCsv('{"":{"":1},"a":{"":2},".":3}')).toEqual([
      [".", "a.", "\\."],
      ["1", "2", "3"],
    ]);
  });

  it("keeps __proto__, toString, dots, backslashes and number-like keys", () => {
    const input =
      '[{"b":1,"__proto__":2,"toString":3,"a.b":4,"a":{"b":5},"c\\\\d":6,"10":7,"2":8},' +
      '{"__proto__":{"__proto__":9},"constructor":10}]';

    expect(parseCsv(input)).toEqual([
      [
        "b",
        "__proto__",
        "toString",
        "a\\.b",
        "a.b",
        "c\\\\d",
        "10",
        "2",
        "__proto__.__proto__",
        "constructor",
      ],
      ["1", "2", "3", "4", "5", "6", "7", "8", "", ""],
      ["", "", "", "", "", "", "", "", "9", "10"],
    ]);
  });

  it("keeps an empty object as {} in its cell", () => {
    expect(parseCsv('{"a":{},"b":{"c":{}},"d":[],"e":[{}]}')).toEqual([
      ["a", "b.c", "d", "e"],
      ["{}", "{}", "[]", "[{}]"],
    ]);
  });

  it("keeps an empty last row and empty rows in the middle", () => {
    expect(parseCsv('[{"a":1},{"a":""},{},{"a":""}]')).toEqual([
      ["a"],
      ["1"],
      [""],
      [""],
      [""],
    ]);
    expect(textOf(convertToCsv('[{"a":1},{"a":""}]', 1))).toBe('a\n1\n""');
    expect(parseCsv('[{"a":1,"b":2},{}]')).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["", ""],
    ]);
  });

  it("keeps a lone empty column name readable", () => {
    expect(textOf(convertToCsv('[{"":1}]', 1))).toBe('""\n1');
  });

  it.each(["{}", "[{},{}]"])("refuses %s, which has no column", (input) => {
    expect(refusal(convertToCsv(input, 1))).toMatch(/no keys/u);
  });
});
