import { describe, expect, it } from "vitest";

import type {
  RepairAssumption,
  RepairAssumptionKind,
  SyntaxEdit,
} from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { ASSUMPTION_CHECKS } from "../../src/engine/repair/assumptionChecks";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";
import { assume, change } from "../fixtures/madeUpLikelyRules";
import { brokenJsonCases } from "../fixtures/broken-json-cases";

// An object, so that a new kind cannot be forgotten here.
const KINDS = Object.keys({
  comment: true,
  "documents-to-array": true,
  "line-break-in-text": true,
  "missing-line-quote": true,
  "missing-name-quote": true,
  "missing-outer-braces": true,
  "plain-property-word": true,
  "python-word": true,
} satisfies Record<RepairAssumptionKind, true>) as readonly RepairAssumptionKind[];

describe("the real assumption checks", () => {
  it.each(KINDS.filter((kind) => ASSUMPTION_CHECKS[kind] === undefined))(
    "reject %s without the required document context",
    (kind) => {
      const edits = [change(1, 5, "true", kind)];
      expect(
        verifyRepairCandidate("[True]", applySyntaxEdits("[True]", edits), edits, [
          assume(kind, 1, 5),
        ]).result,
      ).toBe("rejected");
    },
  );

  it("give no assumption to a safe repair", () => {
    for (const { input, outcome } of brokenJsonCases) {
      if (outcome !== "safe") continue;
      const analysis = analyzeJsonRepair(input);
      expect(analysis.kind === "safe" && analysis.candidate.assumptions).toEqual([]);
    }
  });
});

const verify = (
  original: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
) =>
  verifyRepairCandidate(
    original,
    applySyntaxEdits(original, edits),
    edits,
    assumptions,
  );

/** One word that becomes `written`, over the given range. */
const word = (start: number, end: number, written: string) =>
  [
    [change(start, end, written, "python-word")],
    [assume("python-word", start, end)],
  ] as const;

/** One comment that becomes a space, over the given range. */
const comment = (start: number, end: number, written = " ") =>
  [[change(start, end, written, "comment")], [assume("comment", start, end)]] as const;

type Repair = readonly [
  name: string,
  original: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
];

describe("a repair of a Python word or a comment", () => {
  it.each<Repair>([
    ["True", "[True]", ...word(1, 5, "true")],
    ["False", "[False]", ...word(1, 6, "false")],
    ["None", "[None]", ...word(1, 5, "null")],
    ["a block comment", "[1/* , */]", ...comment(2, 9)],
    ["a line comment up to its line break", "[1//,\r\n]", ...comment(2, 5)],
    ["a line comment at the end", "[1]#", ...comment(3, 4)],
  ])("is accepted: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("verified");
  });

  it.each<Repair>([
    ["True as another word", "[True]", ...word(1, 5, "null")],
    ["True as a text", "[True]", ...word(1, 5, '"True"')],
    ["False as a number", "[False]", ...word(1, 6, "0")],
    ["TRUE", "[TRUE]", ...word(1, 5, "true")],
    ["undefined", "[undefined]", ...word(1, 10, "null")],
    ["NaN", "[NaN]", ...word(1, 4, "null")],
    ["a word that is JSON already", "[true]", ...word(1, 5, "true")],
    ["a part of a longer word", "[Truely]", ...word(1, 5, "true")],
    ["the end of a longer word", "[NotTrue]", ...word(4, 8, "true")],
    ["a word with its space", "[True ]", ...word(1, 6, "true")],
    ["a word in a text", '["True"]', ...word(2, 6, "true")],
    ["the text itself", '["True"]', ...word(1, 7, "true")],
    ["a name", "{None:1}", ...word(1, 5, '"null"')],
    ["a removed word", "[1 True]", ...word(3, 7, "")],

    ["a comment that leaves nothing", "[1/* x */]", ...comment(2, 9, "")],
    ["a comment that becomes a value", "[1,/* 2 */]", ...comment(3, 10, "2")],
    ["a comment that becomes a comma", "[1/* , */ 2]", ...comment(2, 9, ",")],
    ["only the start of a comment", "[1// a b\n]", ...comment(2, 6)],
    ["a comment with its line break", "[1// a\n]", ...comment(2, 7)],
    ["a comment with the value behind it", "[1// a\n,2]", ...comment(2, 9)],
    ["a comment with the space before it", "[1 /**/]", ...comment(2, 7)],
    ["two comments as one", "[1/*a*//*b*/]", ...comment(2, 12)],
    ["a comment without its end", "[1]/* a", ...comment(3, 7)],
    ["a comment that shares its star", "[1]/*/", ...comment(3, 6)],
    ["a sign inside a text", '["# a"]', ...comment(2, 5)],
    ["a text", '[1,"a"]', ...comment(2, 6)],
    ["a slash", "[1/]", ...comment(2, 3)],
  ])("is rejected: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("rejected");
  });

  it.each<Repair>([
    [
      "at the end",
      '{"a":1 // note, "b":2}',
      [change(7, 22, " ", "comment"), change(22, 22, "}", "missing-closing-delimiter")],
      [assume("comment", 7, 22)],
    ],
    [
      "in front of an outer closer",
      '{"a":[1 # 2]\n}',
      [
        change(8, 12, " ", "comment"),
        change(7, 7, "]", "missing-inner-delimiter"),
      ].reverse(),
      [assume("comment", 8, 12)],
    ],
    [
      "far away from the comment",
      '# a\n{"a":[1}',
      [change(0, 3, " ", "comment"), change(11, 11, "]", "missing-inner-delimiter")],
      [assume("comment", 0, 3)],
    ],
    [
      "as a part of a new object",
      '"a" 1#',
      [
        change(0, 0, "{", "pair-to-object"),
        change(3, 3, ":", "pair-to-object"),
        change(5, 5, "}", "pair-to-object"),
        change(5, 6, " ", "comment"),
      ],
      [assume("comment", 5, 6)],
    ],
  ])("never adds a closer beside a removed comment: %s", (_name, original, ...rest) => {
    const [edits, assumptions] = rest;
    expect(() => {
      JSON.parse(applySyntaxEdits(original, edits));
    }).not.toThrow();
    expect(verify(original, edits, assumptions)).toMatchObject({
      reason: "closer-beside-a-removed-comment",
    });
  });

  it.each(["Truely", "True1", "True.", "True\u0301", "True”"])(
    "does not take the start of %s for a word",
    (text) => {
      const check = ASSUMPTION_CHECKS["python-word"];
      expect(check?.(text, { endOffset: 4, startOffset: 0 })).toBeNull();
      expect(check?.("True", { endOffset: 4, startOffset: 0 })).toEqual({
        kind: "literal",
        written: "true",
      });
    },
  );

  it("accepts a new container around a word only when the word is declared", () => {
    const edits = [
      change(0, 0, "[", "pair-to-array"),
      change(3, 3, ",", "pair-to-array"),
      change(4, 8, "null", "python-word"),
      change(8, 8, "]", "pair-to-array"),
    ];
    expect(verify('"a" None', edits, [assume("python-word", 4, 8)]).result).toBe(
      "verified",
    );
    expect(verify('"a" None', edits, []).result).toBe("rejected");
    expect(verify('"a" Nine', edits, [assume("python-word", 4, 8)]).result).toBe(
      "rejected",
    );
  });
});

/** A text that gets its closing quote at `end`. Its first quote may change as well. */
const closing =
  (kind: "missing-line-quote" | "missing-name-quote") =>
  (start: number, end: number, ...others: readonly SyntaxEdit[]) =>
    [
      [...others, change(end, end, '"', kind)].sort(
        (first, second) => first.startOffset - second.startOffset,
      ),
      [assume(kind, start, end)],
    ] as const;
const line = closing("missing-line-quote");
const name = closing("missing-name-quote");

/** Line breaks at the given places in a text, each with what it becomes. */
const breaks = (
  start: number,
  end: number,
  ...places: readonly (readonly [at: number, written: string])[]
) =>
  [
    places.map(([at, written]) => change(at, at + 1, written, "line-break-in-text")),
    [assume("line-break-in-text", start, end)],
  ] as const;

describe("a repair of a text without its closing quote", () => {
  it.each<Repair>([
    ["at the end of its line", '["x\n]', ...line(1, 3)],
    ["in front of a comma", '["x ,\n1]', ...line(1, 3)],
    ["with an escape", '["\\\\x\\u0041\n]', ...line(1, 11)],
    [
      "with a tab",
      '["x\ty\n]',
      ...line(1, 5, change(3, 4, "\\t", "control-character")),
    ],
    [
      "in single quotes",
      "['x\n]",
      ...line(1, 3, change(1, 2, '"', "single-quote-delimiters")),
    ],
    ["a name", '{"a: "x"}', ...name(1, 3)],
    ["a name with spaces behind it", '{"a : "x"}', ...name(1, 3)],
    ["a name with a colon in it", '{"a:b: "x"}', ...name(1, 5)],
  ])("is accepted: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions)).toMatchObject({ result: "verified" });
  });

  it.each<Repair>([
    ["before its last character", '["xy\n]', ...line(1, 3)],
    ["behind the space at the end", '["x \n]', ...line(1, 4)],
    ["behind the comma", '["x,\n1]', ...line(1, 4)],
    ["in front of the first of two commas", '["x,,\n1]', ...line(1, 3)],
    ["at a comma inside the line", '["a, b\n]', ...line(1, 3)],
    ["with a comma inside the line", '["a, b\n]', ...line(1, 6)],
    ["with a bracket on its line", '["a]\n]', ...line(1, 4)],
    ["in front of a bracket", '["a]\n', ...line(1, 3)],
    ["in front of a brace", '{"b":"a}\n', ...line(5, 7)],
    ["with an apostrophe", "[\"it's\n]", ...line(1, 6)],
    ["with a curly quote", '["a”\n]', ...line(1, 4)],
    ["on the next line", '["x\ny\n]', ...line(1, 5)],
    ["of a text that ends on its line", '["x"\n]', ...line(1, 3)],
    ["with nothing in it", '[" \n1]', ...line(1, 2)],
    ["with an escape that JSON does not know", '["\\q\n]', ...line(1, 4)],
    ["on the last line", '{"b":"a', ...line(5, 7)],
    ["with only a line break behind it", '"x\n', ...line(0, 2)],
    ["with only a comment behind it", '"x\n# c', ...line(0, 2)],
    [
      "in curly quotes",
      "[“x\n]",
      ...line(1, 3, change(1, 2, '"', "other-quote-delimiters")),
    ],
    ["with a character less", '["xy\n]', ...line(1, 4, change(2, 3, "", "comment"))],
    ["with another character", '["xy\n]', ...line(1, 4, change(2, 3, "z", "comment"))],

    ["a name with its colon", '{"a: "x"}', ...name(1, 4)],
    ["a name with its space", '{"a : "x"}', ...name(1, 4)],
    ["a name that ends at an earlier colon", '{"a:b: "x"}', ...name(1, 3)],
    ["a name cut inside a word", '{"ab: "x"}', ...name(1, 3)],
    ["a name without a value", '{"a: "}', ...name(1, 3)],
    ["a name in front of another colon", '{"a: ":1}', ...name(1, 3)],
    ["a name in front of a comma", '["a: ",1]', ...name(1, 3)],
    ["a name with nothing in it", '{": "x"}', ...name(1, 2)],
    ["a name that ends in a quote", '{"a\': "x"}', ...name(1, 4)],
    ["a name over two lines", '{"a\n: "x"}', ...name(1, 3)],
    ["a name with its quote", '{"a": "x"}', ...name(1, 3)],
    ["a value as a name", '{"b":"a: "x"}', ...name(5, 7)],
  ])("is rejected: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("rejected");
  });

  it.each<Repair>([
    [
      "with a missing colon",
      '{"a: 1\n"b"\n}',
      [change(6, 6, '"', "missing-line-quote"), change(6, 6, ":", "missing-colon")],
      [assume("missing-line-quote", 1, 6)],
    ],
    [
      "with its own colon",
      '{"a: 1\n: 2}',
      [change(6, 6, '"', "missing-line-quote")],
      [assume("missing-line-quote", 1, 6)],
    ],
    [
      "with an equals sign in it",
      '{"a=1\n: 2}',
      [change(5, 5, '"', "missing-line-quote")],
      [assume("missing-line-quote", 1, 5)],
    ],
    [
      "with a wrong colon",
      '{"a: 1\n= 2}',
      [change(6, 6, '"', "missing-line-quote"), change(7, 8, ":", "wrong-colon")],
      [assume("missing-line-quote", 1, 6)],
    ],
    [
      "in a new object",
      '"a: 1\n"b"',
      [
        change(0, 0, "{", "pair-to-object"),
        change(5, 5, '"', "missing-line-quote"),
        change(5, 5, ":", "pair-to-object"),
        change(9, 9, "}", "pair-to-object"),
      ],
      [assume("missing-line-quote", 0, 5)],
    ],
    ["over two lines", '{"a:\nb": 1}', ...breaks(1, 7, [4, "\\n"])],
  ])("is rejected as a name: %s", (_name, original, ...rest) => {
    const [edits, assumptions] = rest;
    expect(() => {
      JSON.parse(applySyntaxEdits(original, edits));
    }).not.toThrow();
    expect(verify(original, edits, assumptions)).toMatchObject({
      reason: "text-may-hold-a-property",
      result: "rejected",
    });
  });

  it.each<Repair>([
    [
      "in a list whose closer is added",
      '{"t":["x",\n"a: 5\n}',
      [
        change(16, 16, '"', "missing-line-quote"),
        change(16, 16, "]", "missing-inner-delimiter"),
      ],
      [assume("missing-line-quote", 11, 16)],
    ],
    [
      "in a list that is cut",
      '["x","a: 5\n,1',
      [
        change(10, 10, '"', "missing-line-quote"),
        change(13, 13, "]", "missing-closing-delimiter"),
      ],
      [assume("missing-line-quote", 5, 10)],
    ],
    [
      "behind an object whose closer is added",
      '[{"b":1,"c: 2\n]',
      [
        change(7, 7, "}", "missing-closing-delimiter"),
        change(13, 13, '"', "missing-line-quote"),
      ],
      [assume("missing-line-quote", 8, 13)],
    ],
    [
      "in a new list for the last two values",
      '{"n": "J"\n"a: 5\n}',
      [
        change(6, 6, "[", "last-values-to-array"),
        change(9, 9, ",", "last-values-to-array"),
        change(15, 15, '"', "missing-line-quote"),
        change(15, 15, "]", "last-values-to-array"),
      ],
      [assume("missing-line-quote", 10, 15)],
    ],
    [
      "as the first value of such a list",
      '{"n": "a: 5\n"J"}',
      [
        change(6, 6, "[", "last-values-to-array"),
        change(11, 11, '"', "missing-line-quote"),
        change(11, 11, ",", "last-values-to-array"),
        change(15, 15, "]", "last-values-to-array"),
      ],
      [assume("missing-line-quote", 6, 11)],
    ],
    [
      "beside the object",
      '{"n": "J"\n"a: 5\n}',
      [
        change(0, 0, "[", "object-and-value-to-array"),
        change(9, 9, "},", "object-and-value-to-array"),
        change(15, 15, '"', "missing-line-quote"),
        change(16, 17, "]", "object-and-value-to-array"),
      ],
      [assume("missing-line-quote", 10, 15)],
    ],
    [
      "behind a colon that is added",
      '{"n" "a: 5\n}',
      [change(4, 4, ":", "missing-colon"), change(10, 10, '"', "missing-line-quote")],
      [assume("missing-line-quote", 5, 10)],
    ],
    [
      "behind an equals sign",
      '{"n"="a: 5\n}',
      [change(4, 5, ":", "wrong-colon"), change(10, 10, '"', "missing-line-quote")],
      [assume("missing-line-quote", 5, 10)],
    ],
    [
      "with an escaped colon",
      '{"a\\u003A1\n: 2}',
      [change(10, 10, '"', "missing-line-quote")],
      [assume("missing-line-quote", 1, 10)],
    ],
    [
      "with a full-width equals sign",
      '{"a＝1\n: 2}',
      [change(5, 5, '"', "missing-line-quote")],
      [assume("missing-line-quote", 1, 5)],
    ],
  ])("is rejected where it may hold a property: %s", (_name, original, ...rest) => {
    const [edits, assumptions] = rest;
    expect(() => {
      JSON.parse(applySyntaxEdits(original, edits));
    }).not.toThrow();
    expect(verify(original, edits, assumptions)).toMatchObject({
      reason: "text-may-hold-a-property",
      result: "rejected",
    });
  });

  it.each<Repair>([
    ["as a name without a colon in it", '{"a\n: 1}', ...line(1, 3)],
    ["behind the colon of a name", '{"x":"a: 1\n}', ...line(5, 10)],
    ["in a list with both brackets", '["x","a: 1\n]', ...line(5, 10)],
    ["as the whole input", '"a:\nb"', ...breaks(0, 6, [3, "\\n"])],
  ])("is accepted: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions)).toMatchObject({ result: "verified" });
  });

  it("is rejected without its assumption, or with the wrong one", () => {
    const [edits] = line(1, 3);
    expect(verify('["x\n]', edits, []).result).toBe("rejected");
    expect(verify('["x\n]', edits, [assume("missing-name-quote", 1, 3)]).result).toBe(
      "rejected",
    );
    const [nameEdits] = name(1, 3);
    expect(verify('{"a: "x"}', nameEdits, []).result).toBe("rejected");
    expect(
      verify('{"a: "x"}', nameEdits, [assume("missing-line-quote", 1, 3)]).result,
    ).toBe("rejected");
  });

  it("names every text, not only the first", () => {
    const edits = [
      change(3, 3, '"', "missing-line-quote"),
      change(3, 3, ",", "missing-comma"),
      change(6, 6, '"', "missing-line-quote"),
    ];
    const both = [
      assume("missing-line-quote", 1, 3),
      assume("missing-line-quote", 4, 6),
    ];
    expect(verify('["a\n"b\n]', edits, both).result).toBe("verified");
    expect(verify('["a\n"b\n]', edits, both.slice(0, 1)).result).toBe("rejected");
    expect(verify('["a\n"b\n]', edits, both.slice(1)).result).toBe("rejected");
  });
});

describe("a repair of a line break in a text", () => {
  it.each<Repair>([
    ["\\n", '["x\ny"]', ...breaks(1, 6, [3, "\\n"])],
    ["\\r\\n", '["x\r\ny"]', ...breaks(1, 7, [3, "\\r"], [4, "\\n"])],
  ])("is accepted: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions)).toMatchObject({ result: "verified" });
  });

  it.each<Repair>([
    ["as a space", '["x\ny"]', ...breaks(1, 6, [3, " "])],
    ["as nothing", '["x\ny"]', ...breaks(1, 6, [3, ""])],
    ["as two", '["x\ny"]', ...breaks(1, 6, [3, "\\n\\n"])],
    ["as the other line break", '["x\ny"]', ...breaks(1, 6, [3, "\\r"])],
    ["over a part of the text", '["x\ny"]', ...breaks(1, 5, [3, "\\n"])],
    ["over more than the text", '["x\ny" ]', ...breaks(1, 7, [3, "\\n"])],
    ["in a text with an unknown escape", '["\\q\n"]', ...breaks(1, 6, [4, "\\n"])],
    ["in a text without its end", '["x\ny]', ...breaks(1, 6, [3, "\\n"])],
    [
      "in curly quotes",
      "[“x\ny”]",
      [
        change(1, 2, '"', "other-quote-delimiters"),
        change(3, 4, "\\n", "line-break-in-text"),
        change(5, 6, '"', "other-quote-delimiters"),
      ],
      [assume("line-break-in-text", 1, 6)],
    ],
  ])("is rejected: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("rejected");
  });

  it("is rejected without its assumption", () => {
    const [edits] = breaks(1, 6, [3, "\\n"]);
    expect(verify('["x\ny"]', edits, []).result).toBe("rejected");
  });
});

const LIST = "documents-to-array";
const BRACES = "missing-outer-braces";

/** The edits and the assumption of a list around documents that end at these places. */
const list = (start: number, ...ends: readonly number[]) => {
  const end = ends.at(-1) ?? start;
  return [
    [
      change(start, start, "[", LIST),
      ...ends.slice(0, -1).map((offset) => change(offset, offset, ",", LIST)),
      change(end, end, "]", LIST),
    ],
    [assume(LIST, start, end)],
  ] as const;
};

/** The edits and the assumption of braces around the given range. */
const braces = (start: number, end: number) =>
  [
    [change(start, start, "{", BRACES), change(end, end, "}", BRACES)],
    [assume(BRACES, start, end)],
  ] as const;

const inOrder = (...edits: readonly SyntaxEdit[]): readonly SyntaxEdit[] =>
  [...edits].sort((first, second) => first.startOffset - second.startOffset);

describe("a repair that adds a list or braces around the whole input", () => {
  it.each<Repair>([
    ["two documents", "[1]\n[2]", ...list(0, 3, 7)],
    ["three with spaces around them", " {} \r\n\t[]\n{}\n", ...list(1, 3, 9, 12)],
    ["properties", '"a":1,"b":2', ...braces(0, 11)],
    ["one property", ' "a":[1] ', ...braces(1, 8)],
    [
      "documents with a missing comma in one",
      "[1 2]\n[3]",
      inOrder(...list(0, 5, 9)[0], change(2, 2, ",", "missing-comma")),
      list(0, 5, 9)[1],
    ],
    [
      "documents with a word in one",
      "[None]\n[3]",
      inOrder(...list(0, 6, 10)[0], change(1, 5, "null", "python-word")),
      [...list(0, 6, 10)[1], assume("python-word", 1, 5)],
    ],
  ])("is accepted: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("verified");
  });

  it.each<Repair>([
    ["one document", "[1]", ...list(0, 3)],
    ["documents on one line", "[1] [2]", ...list(0, 3, 7)],
    ["touching documents", "[1][2]", ...list(0, 3, 6)],
    ["two of three on one line", "[1]\n[2] [3]", ...list(0, 3, 7, 11)],
    ["numbers", "1\n2", ...list(0, 1, 3)],
    ["a number among documents", "[1]\n2\n[3]", ...list(0, 3, 5, 9)],
    ["a text among documents", '[1]\n"a"', ...list(0, 3, 7)],
    ["another line break than JSON knows", "[1]\u2028[2]", ...list(0, 3, 7)],
    ["properties as documents", '"a":1\n"b":2', ...list(0, 5, 11)],
    ["documents as properties", "[1]\n[2]", ...braces(0, 7)],

    ["no assumption", "[1]\n[2]", list(0, 3, 7)[0], []],
    ["braces without an assumption", '"a":1', braces(0, 5)[0], []],
    ["the other assumption", '"a":1', braces(0, 5)[0], [assume(LIST, 0, 5)]],
    ["an assumption without edits", "[[1],\n[2]]", [], [assume(LIST, 0, 10)]],
    ["a range that is too short", "[1]\n[2]", list(0, 3, 7)[0], [assume(LIST, 0, 3)]],
    ["a range with a space", "[1]\n[2] ", list(0, 3, 7)[0], [assume(LIST, 0, 8)]],
    ["a list that starts too early", " [1]\n[2]", ...list(0, 4, 8)],
    ["braces that start too early", ' "a":1', ...braces(0, 6)],
    ["braces that end too late", '"a":1 ', ...braces(0, 6)],
    [
      "a range of properties with a space",
      '"a":1 ',
      braces(0, 5)[0],
      [assume(BRACES, 0, 6)],
    ],
    [
      "the assumption twice",
      "[1]\n[2]",
      list(0, 3, 7)[0],
      [assume(LIST, 0, 7), assume(LIST, 0, 7)],
    ],
    [
      "both assumptions",
      "[1]\n[2]",
      list(0, 3, 7)[0],
      [assume(LIST, 0, 7), assume(BRACES, 0, 7)],
    ],
    [
      "the assumption behind another one",
      "[None]\n[3]",
      inOrder(...list(0, 6, 10)[0], change(1, 5, "null", "python-word")),
      [assume("python-word", 1, 5), assume(LIST, 0, 10)],
    ],

    [
      "a comma of another kind between documents",
      "[1]\n[2]",
      [
        change(0, 0, "[", LIST),
        change(3, 3, ",", "missing-comma"),
        change(7, 7, "]", LIST),
      ],
      [assume(LIST, 0, 7)],
    ],
    [
      "brackets of another kind",
      "[1]\n[2]",
      [
        change(0, 0, "[", LIST),
        change(3, 3, ",", LIST),
        change(7, 7, "]", "missing-closing-delimiter"),
      ],
      [assume(LIST, 0, 7)],
    ],
    [
      "a comma on the next line",
      "[1]\n[2]",
      [change(0, 0, "[", LIST), change(4, 4, ",", LIST), change(7, 7, "]", LIST)],
      [assume(LIST, 0, 7)],
    ],
    [
      "only the first two in the list",
      "[1]\n[2]\n;",
      [...list(0, 3, 7)[0], change(8, 9, "", "final-semicolon")],
      [assume(LIST, 0, 9)],
    ],
    [
      "a second list inside",
      "[1]\n[2]",
      [
        change(0, 0, "[", LIST),
        change(0, 0, "[", LIST),
        change(3, 3, ",", LIST),
        change(7, 7, "]", LIST),
        change(7, 7, "]", LIST),
      ],
      [assume(LIST, 0, 7)],
    ],
    [
      "a removed document",
      "[1]\n[2]\n[3]",
      inOrder(...list(0, 3, 11)[0], change(4, 8, "", LIST)),
      list(0, 11)[1],
    ],
    [
      "documents that change their places",
      "[1]\n[2]",
      [change(0, 7, "[[2],\n[1]]", LIST)],
      [assume(LIST, 0, 7)],
    ],

    // Together with the other changes of the structure
    [
      "a document without its closer",
      '{"a":[1}\n[2]',
      inOrder(...list(0, 8, 12)[0], change(7, 7, "]", "missing-inner-delimiter")),
      list(0, 8, 12)[1],
    ],
    [
      "a last document that is cut",
      "[1]\n[2",
      [
        ...list(0, 3)[0].slice(0, 1),
        change(3, 3, ",", LIST),
        change(6, 6, "]", "missing-closing-delimiter"),
        change(6, 6, "]", LIST),
      ],
      [assume(LIST, 0, 6)],
    ],
    [
      "a first document that is cut",
      "[1\n[2]",
      [
        change(0, 0, "[", LIST),
        change(2, 2, "]", "missing-inner-delimiter"),
        change(2, 2, ",", LIST),
        change(6, 6, "]", LIST),
      ],
      [assume(LIST, 0, 6)],
    ],
    [
      "two last values as a list",
      '[1]\n{"a":1 2}',
      inOrder(
        ...list(0, 3, 13)[0],
        change(9, 9, "[", "last-values-to-array"),
        change(10, 10, ",", "last-values-to-array"),
        change(12, 12, "]", "last-values-to-array"),
      ),
      list(0, 3, 13)[1],
    ],
    [
      "a pair as a property",
      '"a" 1',
      [
        change(0, 0, "{", "pair-to-object"),
        change(3, 3, ":", "pair-to-object"),
        change(5, 5, "}", "pair-to-object"),
      ],
      [assume(BRACES, 0, 5)],
    ],
    [
      "a pair with braces and a colon",
      '"a" 1',
      inOrder(...braces(0, 5)[0], change(3, 3, ":", "missing-colon")),
      braces(0, 5)[1],
    ],
    [
      "properties with a missing closer",
      '"a":[1,"b"',
      [
        change(0, 0, "{", BRACES),
        change(10, 10, "]", "missing-inner-delimiter"),
        change(10, 10, "}", BRACES),
      ],
      [assume(BRACES, 0, 10)],
    ],
    [
      "a comment between documents",
      "[1]//\n[2]",
      inOrder(...list(0, 3, 9)[0], change(3, 5, " ", "comment")),
      [...list(0, 3, 9)[1], assume("comment", 3, 5)],
    ],

    // Properties that are not clear
    ["a name that comes back", '"a":1,"a":2', ...braces(0, 11)],
    ["a name that comes back as an escape", '"a":1,"\\u0061":2', ...braces(0, 16)],
    [
      "a first name without quotes",
      "a:1",
      [
        change(0, 0, "{", BRACES),
        change(0, 1, '"a"', "unquoted-name"),
        change(3, 3, "}", BRACES),
      ],
      [assume(BRACES, 0, 3)],
    ],
    [
      "a first name with an equals sign",
      '"a"=1',
      inOrder(...braces(0, 5)[0], change(3, 4, ":", "wrong-colon")),
      braces(0, 5)[1],
    ],
    [
      "a first name without its closing quote",
      '"a: "x"',
      inOrder(...braces(0, 7)[0], change(2, 2, '"', "missing-name-quote")),
      [...braces(0, 7)[1], assume("missing-name-quote", 0, 2)],
    ],
    [
      "a comma at the end",
      '"a":1,',
      [
        change(0, 0, "{", BRACES),
        change(5, 6, "", "trailing-comma"),
        change(6, 6, "}", BRACES),
      ],
      [assume(BRACES, 0, 6)],
    ],
    [
      "a comma behind the braces",
      '"a":1,',
      [...braces(0, 5)[0], change(5, 6, "", "trailing-comma")],
      [assume(BRACES, 0, 5)],
    ],
    ["only the first property", '"a":1,"b":2', braces(0, 5)[0], braces(0, 5)[1]],
    ["the inside of an object", '{"a":{"b":1}}', ...braces(1, 12)],
    ["an object that has braces", '{"a":1}', ...braces(0, 7)],
  ])("is rejected: %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("rejected");
  });
});
