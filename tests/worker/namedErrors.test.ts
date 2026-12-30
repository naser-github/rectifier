import { describe, expect, it } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { parseDiagnostics } from "../../src/worker/diagnostics";
import { brokenJsonCases } from "../fixtures/broken-json-cases";

/** Message, line and column of each certain error. */
const certain = (text: string) =>
  parseDiagnostics(text)
    .filter((error) => error.reliability === "confirmed")
    .map(({ message, position }) => [message, position.line, position.column]);

const uncertainOffsets = (text: string) =>
  parseDiagnostics(text)
    .filter((error) => error.reliability === "uncertain-follow-on")
    .map((error) => error.position.offset);

const LINE_QUOTE = "A closing quote may be missing on this line.";
const NOT_VALID = "This string is not valid JSON.";
const STRAIGHT = "Use straight double quotes here.";
const BAD_CHARACTER = "This character is not valid here.";
const COMMENT = "Comments are not allowed in JSON.";
const COLON = "JSON uses a colon here.";
const COMMA = "JSON uses a comma here.";

const userExample = brokenJsonCases.find((row) => row.id === 60)?.input ?? "";

describe("a missing closing quote after a property name", () => {
  const after = (name: string) => `A closing quote may be missing after "${name}".`;

  it.each([
    ['{"name: "John"}', "name", 1, 2],
    ['{\n  "name: "John",\n  "x": 1\n}', "name", 2, 3],
    ['{"a":1,"name: "John"}', "name", 1, 8],
    ['{"age: "5"}', "age", 1, 2],
    ['{"name: ""}', "name", 1, 2],
    // A closing quote of another kind is not part of the name.
    [`{'a":'b'}`, "a", 1, 2],
    ['{"a\\": "b"}', "a", 1, 2],
    ['{"a”: "b"}', "a", 1, 2],
  ])("names the property in %j", (text, name, line, column) => {
    expect(certain(text)).toEqual([[after(name), line, column]]);
  });

  it("names the errors beside it as well", () => {
    const single = "Single quotes are not valid JSON string delimiters.";
    expect(certain("{'name: 'John'}")).toEqual([
      [single, 1, 2],
      [after("name"), 1, 2],
      [single, 1, 9],
    ]);
    expect(certain('{\n"a":1\n"name: "John"}')).toEqual([
      ["Missing comma at the end of line 2.", 3, 1],
      [after("name"), 3, 1],
    ]);
  });

  it("names every missing quote and comma of the user's example", () => {
    expect(certain(userExample)).toEqual([
      [after("name"), 2, 3],
      ["Missing comma at the end of line 3.", 4, 3],
      [LINE_QUOTE, 6, 14],
      ["Missing comma at the end of line 7.", 8, 3],
      [LINE_QUOTE, 9, 5],
      ["Missing comma at the end of line 9.", 10, 5],
      [LINE_QUOTE, 10, 5],
    ]);
    expect(uncertainOffsets(userExample)).toEqual([]);
  });

  it("does not claim it where the quote touches the value before it", () => {
    expect(certain(`{"a":1',"b":'c'}`)).toEqual([[NOT_VALID, 1, 7]]);
  });

  it("does not claim it for a value, or where Repair JSON adds a colon", () => {
    expect(certain('{"a":"b: "c"}')).toEqual([
      ["This word is not a JSON value.", 1, 11],
    ]);
    expect(certain('{"a: b" 1}')).toEqual([['Expected a colon after "a: b".', 1, 9]]);
    expect(analyzeJsonRepair('{"a: b" 1}').kind).toBe("safe");
  });
});

describe("text that runs over the end of its line", () => {
  it.each([
    ['{\n  "a": "x,\n  "b": 1\n}', 2, 8],
    ['{\n  "a": "x\n}', 2, 8],
    ['{\r\n  "a": "x,\r\n  "b": 1\r\n}', 2, 8],
    ['[{"a":"x},\n{"b":1}]', 1, 7],
    ['{"a: 1,\n"b": 2}', 1, 2],
    // A comment sign inside the text does not start a comment.
    ['{"a":"x, // note\n"b":1}', 1, 6],
  ])("points at the opening quote in %j", (text, line, column) => {
    expect(certain(text).at(-1)).toEqual([LINE_QUOTE, line, column]);
  });

  it("names every such line, with the comma between them", () => {
    expect(certain('[\n  "editor\n  "viewer\n]')).toEqual([
      [LINE_QUOTE, 2, 3],
      ["Missing comma at the end of line 2.", 3, 3],
      [LINE_QUOTE, 3, 3],
    ]);
  });

  it("names the single quotes beside it", () => {
    expect(certain("['x,\n'y']")).toEqual([
      ["Single quotes are not valid JSON string delimiters.", 1, 2],
      [LINE_QUOTE, 1, 2],
      ["Single quotes are not valid JSON string delimiters.", 2, 1],
    ]);
  });

  it.each([
    '{"a":"x\ny"}',
    '{"a":"x\ny"\n}',
    '{"a":"x\n"}',
    '["x\ny", 1]',
    '["x\ny" "z"]',
    '{"x\ny":1}',
    '["x\ny"/* c */]',
    '["x\ny"# c\n]',
    '["a,\n" 2,\n3]',
    '{"a":"one\nsay "hi" now"}',
    '{"a":"x\ty"}',
    '{"a":"C:\\Users"}',
  ])("does not claim a missing quote in %j", (text) => {
    const messages = parseDiagnostics(text).map((error) => error.message);

    expect(messages).toContain(NOT_VALID);
    expect(messages).not.toContain(LINE_QUOTE);
  });

  it("does not blame a quote that touches the word before it", () => {
    expect(certain('{"a": x",\n"b": 1}')).not.toContainEqual(
      expect.arrayContaining([LINE_QUOTE]),
    );
  });

  it("keeps the other message when the last line has no end", () => {
    expect(certain('{"a":1,"b":"hel')).toEqual([["The string is not closed.", 1, 12]]);
  });
});

describe("what may be missing around all values", () => {
  const SECOND = "A second JSON document starts here.";
  const BRACES = "Braces are missing around these properties.";

  it("points at the second document once, and at the errors in each", () => {
    expect(certain('{"a":1}\n\n  {"a":2 "b":3}\n{"a":3,}')).toEqual([
      [SECOND, 3, 3],
      ["Missing comma at line 3.", 3, 10],
      ["Trailing comma is not allowed in JSON.", 4, 7],
    ]);
  });

  it("points at the first name, and at the errors in the properties", () => {
    expect(certain('\n "a": 1\n "b": "x\n "c": True')).toEqual([
      [BRACES, 2, 2],
      ["Missing comma at the end of line 2.", 3, 2],
      [LINE_QUOTE, 3, 7],
      ["Missing comma at the end of line 3.", 4, 2],
      ["JSON writes this as true.", 4, 7],
    ]);
  });

  it.each(['{"a":1}{"a":2}', '{"a":1} // b\n{"a":2}', '"a":1,"a":2', "1 2"])(
    "keeps the other message where no repair is offered: %j",
    (text) => {
      const messages = parseDiagnostics(text).map((error) => error.message);

      expect(messages).toContain("Unexpected content after the end of the JSON.");
      expect(messages).not.toContain(SECOND);
      expect(messages).not.toContain(BRACES);
    },
  );
});

describe("words of other languages", () => {
  it.each([
    ["True", "JSON writes this as true."],
    ["False", "JSON writes this as false."],
    ["None", "JSON writes this as null."],
    ["undefined", "JSON has no undefined."],
    ["NaN", "JSON has no NaN."],
    ["Infinity", "JSON has no Infinity."],
    ["-Infinity", "JSON has no -Infinity."],
  ])("explains %s", (word, message) => {
    expect(certain(`{\n"a": ${word}}`)).toEqual([[message, 2, 6]]);
  });

  it("names a word in the wrong place once", () => {
    for (const text of ['{"a":1, True}', '["a"True]', "{True}"]) {
      const words = parseDiagnostics(text).filter(
        (error) => error.message === "JSON writes this as true.",
      );
      expect(words).toHaveLength(1);
      expect(words[0]).toMatchObject({
        reliability: "confirmed",
        repairState: "manual",
      });
    }
  });

  it("names a missing comma beside a word", () => {
    expect(certain("[True None]")).toEqual([
      ["JSON writes this as true.", 1, 2],
      ["Missing comma at line 1.", 1, 7],
      ["JSON writes this as null.", 1, 7],
    ]);
  });

  it.each(["TRUE", "Truely", "None@", "undefined\u00a0"])(
    "does not know the word %j",
    (word) => {
      expect(certain(`[${word}]`)).toEqual([["This word is not a JSON value.", 1, 2]]);
    },
  );
});

describe("property names without quotes", () => {
  const needs = (name: string) => `The property name "${name}" needs double quotes.`;

  it("names each of them and goes on", () => {
    expect(certain("{a:1}")).toEqual([[needs("a"), 1, 2]]);
    expect(certain('{name:"John",age:3 "x":1}')).toEqual([
      [needs("name"), 1, 2],
      [needs("age"), 1, 14],
      ["Missing comma at line 1.", 1, 20],
    ]);
  });

  it.each(["null", "1", "True", "first-name", "@id", "$ref"])("names %s", (name) => {
    expect(certain(`{${name}:1}`)).toEqual([[needs(name), 1, 2]]);
  });

  it("names one after a missing comma", () => {
    expect(certain('{"a":1\nb:2}')).toEqual([[needs("b"), 2, 1]]);
  });

  it("does not take a value or a word without a colon for a name", () => {
    expect(certain('{"a":John}')).toEqual([['The word "John" may be text.', 1, 6]]);
    expect(certain("{a b:1}")).toEqual([["This word is not a JSON value.", 1, 2]]);
  });
});

describe("other quotes", () => {
  it.each([
    ["{“a”:1}", 1, 2],
    ["{\n‘a’:1}", 2, 1],
    ["{`a`:1}", 1, 2],
    ['{"a":“New York”}', 1, 6],
    ['{"a":„Berlin“}', 1, 6],
    ['{"a":‘it’s’}', 1, 6],
    ['{"a":“see http://x // y”}', 1, 6],
    ['{"a":“x\n}', 1, 6],
    ['{"a":“hello world}', 1, 6],
    ['{“a":1}', 1, 2],
    ['{"a":“say "hi" now”, "b":2}', 1, 6],
  ])("asks for straight quotes in %j", (text, line, column) => {
    expect(certain(text)).toEqual([[STRAIGHT, line, column]]);
  });

  it("reports each text once", () => {
    expect(certain("{“a”:“b”}")).toEqual([
      [STRAIGHT, 1, 2],
      [STRAIGHT, 1, 6],
    ]);
  });

  it("leaves them alone inside normal text and in a code fence", () => {
    expect(certain('{"a":"“x” `y`",}')).toEqual([
      ["Trailing comma is not allowed in JSON.", 1, 15],
    ]);
    expect(certain('```json\n{"a":1}\n```')[0]).toEqual([BAD_CHARACTER, 1, 1]);
  });

  it("does not take an apostrophe in a word for an opening quote", () => {
    expect(certain("[don’t, can’t]").map(([, , column]) => column)).toEqual([2, 9]);
  });
});

describe("wrong separators", () => {
  it.each([
    ['{"a"=1}', COLON, 1, 5],
    ['{"a"=>1}', COLON, 1, 5],
    ['{"a"\n=> 1}', COLON, 2, 1],
    ['{"a":1;"b":2}', COMMA, 1, 7],
    ["[1;2]", COMMA, 1, 3],
    ["[{};\n[]]", COMMA, 1, 4],
  ])("names the right one in %j", (text, message, line, column) => {
    expect(certain(text)).toEqual([[message, line, column]]);
  });

  it("reports all of them", () => {
    expect(certain('{"a"=1;"b"=2 "c":3}')).toEqual([
      [COLON, 1, 5],
      [COMMA, 1, 7],
      [COLON, 1, 11],
      ["Missing comma at line 1.", 1, 14],
    ]);
  });

  it.each([
    ['{"a":1};', 1, 8],
    ['{"a":1;}', 1, 7],
    ["[1=2]", 1, 3],
    ['{"a":=1}', 1, 6],
    ["[;1]", 1, 2],
  ])("does not ask for a colon or comma where none fits: %j", (text, line, column) => {
    expect(certain(text)).toEqual([[BAD_CHARACTER, line, column]]);
  });

  const lists = (text: string) =>
    parseDiagnostics(text).map(({ message, position, repairState }) => [
      message,
      position.offset,
      repairState,
    ]);
  const TWO_WAYS = "The items of this list are separated in two ways.";
  const NOTHING_BEFORE = "This comma has nothing before it.";
  const ARRAY_OPEN = "This array is missing a closing bracket.";
  const OBJECT_OPEN = "This object is missing a closing brace.";

  it.each([
    ['{"a"=1}', [[COLON, 4, "eligible"]]],
    ['{"a":1;"b":2}', [[COMMA, 6, "eligible"]]],
    ['{"a":1,,"b":2}', [[NOTHING_BEFORE, 7, "eligible"]]],
    ['{"a":[1,2}', [[ARRAY_OPEN, 9, "eligible"]]],
    ['[{"a":1]', [[OBJECT_OPEN, 7, "eligible"]]],
    // In a list an item may be lost.
    ["[1,,2]", [[NOTHING_BEFORE, 3, "manual"]]],
    ["[1,5;2,5]", [[TWO_WAYS, 4, "manual"]]],
    [
      "[1;2,3]",
      [
        [COMMA, 2, "blocked"],
        [TWO_WAYS, 4, "manual"],
      ],
    ],
    [
      '{"a":1;b:2}',
      [
        [COMMA, 6, "manual"],
        ['The property name "b" needs double quotes.', 7, "manual"],
      ],
    ],
    // The closers fit in number, so one of them is wrong and none is missing.
    ['{"a":[1}]', [["Expected a comma or a closing delimiter.", 7, "manual"]]],
  ])("says in %j what a repair can do", (text, expected) => {
    expect(lists(text)).toEqual(expected);
  });

  it("goes on behind a list without its closer", () => {
    expect(lists('[{"a":[1},{"b":@}]')).toEqual([
      [ARRAY_OPEN, 8, "blocked"],
      [BAD_CHARACTER, 15, "manual"],
    ]);
  });

  it("keeps what follows a broken separator as uncertain", () => {
    expect(certain('{"a":==1, "b";2}')).toEqual([[BAD_CHARACTER, 1, 6]]);
    expect(uncertainOffsets('{"a":==1, "b";2}')).toEqual([6, 13]);
  });
});

describe("comments", () => {
  it("knows # comments, also with a quote in them", () => {
    expect(certain('{"a":1 # it\'s "one\n}')).toEqual([[COMMENT, 1, 8]]);
    expect(certain('# x\n{"a":1 "b":2}')).toEqual([
      [COMMENT, 1, 1],
      ["Missing comma at line 2.", 2, 8],
    ]);
  });

  it("keeps the place of what follows an emoji in a comment", () => {
    const errors = parseDiagnostics('{"a":1 /*😀*/ "b":2}');

    expect(errors.map((error) => error.position.offset)).toEqual([7, 14]);
    expect(errors[1]?.message).toBe("Missing comma at line 1.");
  });

  it.each([
    '{"a":"x\n// y"}',
    '{"a":"x\n/* y"}',
    '{"a":"x\n# y"}',
    "{'a':'x // y'}",
    "{“a”:“x // y”}",
    "{`a`:`x # y`}",
    '["//x", "#y" "/*z"]',
  ])("finds no comment inside the text of %j", (text) => {
    const messages = parseDiagnostics(text).map((error) => error.message);

    expect(messages.length).toBeGreaterThan(0);
    expect(messages).not.toContain(COMMENT);
    expect(messages).not.toContain("The comment is not closed.");
  });

  it("does not read the value after a comment as glued to the one before", () => {
    expect(certain("[1/* x */2]")).toEqual([
      [COMMENT, 1, 3],
      ["Missing comma at line 1.", 1, 10],
    ]);
  });
});

describe("names in messages", () => {
  const colonAfter = (name: string) => `Expected a colon after "${name}".`;

  it("names the property that misses its colon", () => {
    expect(certain('{"a" 1}')).toEqual([[colonAfter("a"), 1, 6]]);
    expect(certain('{"a"}')).toEqual([[colonAfter("a"), 1, 5]]);
    expect(certain('{"a"')).toContainEqual([colonAfter("a"), 1, 5]);
  });

  it.each(['{"" 1}', '{"  " 1}', "{'' 1}"])(
    "uses general words for the blank name in %j",
    (text) => {
      expect(parseDiagnostics(text).map((error) => error.message)).toContain(
        "Expected a colon after the property name.",
      );
    },
  );

  it("cuts a long name at 40 characters and keeps characters whole", () => {
    expect(certain(`{"${"x".repeat(40)}" 1}`)[0]?.[0]).toBe(colonAfter("x".repeat(40)));
    expect(certain(`{"${"x".repeat(41)}" 1}`)[0]?.[0]).toBe(
      colonAfter(`${"x".repeat(40)}…`),
    );
    expect(certain(`{"${"😀".repeat(50)}" 1}`)[0]?.[0]).toBe(
      colonAfter(`${"😀".repeat(40)}…`),
    );
  });

  it("shows line breaks in a name as spaces", () => {
    expect(certain('{"a\nb\r\nc"}')).toContainEqual([colonAfter("a b c"), 3, 3]);
  });
});

it.each([
  ["'", 1],
  ["[1,'", 4],
  ["{'a':'", 6],
])("reports the lone single quote in %j once", (text, column) => {
  const places = parseDiagnostics(text)
    .filter((error) => error.code === "json.single-quote-delimiters")
    .map((error) => error.position.column);

  expect(places.filter((place) => place === column)).toHaveLength(1);
  expect(new Set(places).size).toBe(places.length);
});

it("says which separator to use", () => {
  const explain = (text: string) => parseDiagnostics(text)[0]?.explanation;

  expect(explain('{"a"=1}')).toBe(
    "Use a colon, not = or =>, between a property name and its value.",
  );
  expect(explain("[1;2]")).toBe(
    "Use a comma, not a semicolon, between two values or two properties.",
  );
});

describe("text that needs other quotes or an escape", () => {
  const SINGLE = "Single quotes are not valid JSON string delimiters.";
  const listed = (text: string) =>
    parseDiagnostics(text).map(({ explanation, message, position, repairState }) => [
      message,
      position.offset,
      repairState,
      explanation,
    ]);
  const lists = (text: string) => listed(text).map((error) => error.slice(0, 3));
  const TAB =
    "It holds a raw tab or another control character. JSON writes a tab as \\t.";
  const TWO_TEXTS =
    "It holds a quote next to a separator, a bracket or another quote, so it may be two texts.";
  const LINE_BREAK = "It holds a line break. JSON writes one as \\n.";
  const ESCAPE = "It holds a raw line break, or an escape that JSON does not know.";

  it.each([
    [`{'a':'say "hi"'}`, SINGLE, [1, 5]],
    [`{'a':'it\\'s'}`, SINGLE, [1, 5]],
    ["{“a”:“b”}", STRAIGHT, [1, 5]],
    ["{`a`:‘b’}", STRAIGHT, [1, 5]],
    ['{"a":"x\ty"}', NOT_VALID, [5]],
  ])("is repairable, and listed once for each text in %j", (text, message, places) => {
    expect(lists(text)).toEqual(places.map((place) => [message, place, "eligible"]));
  });

  it("lists the quotes and the tab of one text", () => {
    expect(lists("['a\tb' “\t”]")).toEqual([
      [SINGLE, 1, "eligible"],
      [NOT_VALID, 1, "eligible"],
      ["Missing comma at line 1.", 7, "eligible"],
      [STRAIGHT, 7, "eligible"],
      [NOT_VALID, 7, "eligible"],
    ]);
  });

  it.each([
    ['{“a":1}', 1],
    ["[‘it’s’]", 1],
    ['[“a","b”]', 1],
    ["[`${x}`]", 1],
    ["[„a“]", 1],
  ])("asks to fix unclear quotes by hand in %j", (text, offset) => {
    expect(lists(text)[0]).toEqual([STRAIGHT, offset, "manual"]);
  });

  it.each([
    [`['a","b']`, TWO_TEXTS],
    [`{'a':'x";"admin"="true'}`, TWO_TEXTS],
    [`['a" "b']`, TWO_TEXTS],
    ["['a”,“b']", TWO_TEXTS],
    [`['a' "b“,'c"]`, TWO_TEXTS],
    [`["b“,'c" 'a']`, TWO_TEXTS],
    [`['say "hi"\n']`, LINE_BREAK],
    [`['say "hi" \\q']`, ESCAPE],
    ['["x\ny"]', LINE_BREAK],
    ['["x\\q\ny"]', ESCAPE],
    ['["x\ty"]', TAB],
  ])("names the real cause in %j", (text, explanation) => {
    expect(
      parseDiagnostics(text)
        .filter((error) => error.message === NOT_VALID)
        .map((error) => error.explanation),
    ).toEqual([explanation]);
  });

  it("is blocked beside an error that needs manual work", () => {
    expect(lists("[“a”, @]")).toEqual([
      [STRAIGHT, 1, "blocked"],
      [BAD_CHARACTER, 6, "manual"],
    ]);
  });

  it("is uncertain behind a broken structure", () => {
    expect(uncertainOffsets('[1} “a” "\t"')).toEqual([4, 8]);
    expect(uncertainOffsets('{"a":1} "\t"')).toEqual([8]);
  });

  it("is listed where two values have nothing between them", () => {
    expect(lists('"\t" “a”')).toEqual([
      [NOT_VALID, 0, "eligible"],
      ["Two values have nothing between them.", 4, "eligible"],
      [STRAIGHT, 4, "eligible"],
    ]);
  });
});

describe("names, numbers and characters around the JSON", () => {
  const listed = (text: string) =>
    parseDiagnostics(text).map(({ message, position, repairState }) => [
      message,
      position.offset,
      repairState,
    ]);
  const needs = (name: string) => `The property name "${name}" needs double quotes.`;
  const NUMBER = "This is not a valid number.";
  const MARK = "An invisible mark stands before the JSON.";
  const SPACE = "This is not a normal space.";
  const UNCLEAR_COMMA = "A comma may be missing here.";
  const WORD = "This word is not a JSON value.";

  it.each([
    [
      "{a:.5,b=+1}",
      [
        [needs("a"), 1, "eligible"],
        [NUMBER, 3, "eligible"],
        [needs("b"), 6, "eligible"],
        [COLON, 7, "eligible"],
        [NUMBER, 8, "eligible"],
      ],
    ],
    [
      "\ufeff{\u00a0a:1};",
      [
        [MARK, 0, "eligible"],
        [SPACE, 2, "eligible"],
        [needs("a"), 3, "eligible"],
        [BAD_CHARACTER, 7, "eligible"],
      ],
    ],
    [
      "```json\n[1 2]\n```",
      [
        [BAD_CHARACTER, 0, "eligible"],
        ["Missing comma at line 2.", 11, "eligible"],
        [BAD_CHARACTER, 13, "eligible"],
      ],
    ],
    // The comma may stand for a sum, or split one number.
    [
      "[1 +2]",
      [
        [UNCLEAR_COMMA, 3, "manual"],
        [NUMBER, 3, "blocked"],
      ],
    ],
    [
      "[+1 2, 3 4]",
      [
        [NUMBER, 1, "blocked"],
        [UNCLEAR_COMMA, 4, "manual"],
        ["Missing comma at line 1.", 9, "blocked"],
      ],
    ],
    ["[1\u00a0,2]", [[SPACE, 2, "manual"]]],
    [
      "[1\u00a0234]",
      [
        [SPACE, 2, "manual"],
        ["Missing comma at line 1.", 3, "blocked"],
      ],
    ],
    ["{null:1}", [[needs("null"), 1, "manual"]]],
    ['{"a":1 b:2}', [[needs("b"), 7, "manual"]]],
    [
      '{"a":b:1}',
      [
        [WORD, 5, "manual"],
        ["Expected a comma or a closing delimiter.", 6, "manual"],
      ],
    ],
    ["[1,\ufeff2]", [[BAD_CHARACTER, 3, "manual"]]],
    [
      "```js\n[1]\n```",
      [
        [BAD_CHARACTER, 0, "manual"],
        ["Unexpected content after the end of the JSON.", 6, "manual"],
        [BAD_CHARACTER, 10, "manual"],
      ],
    ],
  ])("says in %j what a repair can do", (text, expected) => {
    expect(listed(text)).toEqual(expected);
  });

  it("explains each of them", () => {
    const explain = (text: string) => parseDiagnostics(text)[0]?.explanation;

    expect(explain("```\n[1]\n```")).toBe(
      "Lines with ``` mark code in Markdown. They are not part of the JSON.",
    );
    expect(explain("[1];")).toBe("JSON has no semicolon at its end.");
    expect(explain("[.5]")).toBe(
      "A JSON number has no plus sign and needs a digit before its dot, as in 0.5.",
    );
    expect(explain("[1 .5]")).toBe(
      "The number beside this place may also be part of a sum or of a longer number.",
    );
  });
});

it("gives every new error an explanation", () => {
  const all = brokenJsonCases.flatMap((row) => parseDiagnostics(row.input));

  expect(all.every((error) => (error.explanation?.length ?? 0) > 20)).toBe(true);
});
