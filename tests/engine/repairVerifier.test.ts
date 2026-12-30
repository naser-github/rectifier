/**
 * Forged repairs. The search never makes them, so only the verifier can stop
 * them. A step that adds a kind of change adds its forged repairs here.
 */
import { describe, expect, it } from "vitest";

import type {
  RepairAssumptionKind,
  RepairCandidate,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";

// An object, so that a new kind cannot be forgotten here.
const ALL_KINDS = Object.keys({
  "byte-order-mark": true,
  "code-fence": true,
  "control-character": true,
  "escaped-single-quote": true,
  "extra-comma": true,
  "final-semicolon": true,
  "last-values-to-array": true,
  "missing-closing-delimiter": true,
  "missing-colon": true,
  "missing-comma": true,
  "missing-inner-delimiter": true,
  "non-breaking-space": true,
  "number-form": true,
  "object-and-value-to-array": true,
  "pair-to-array": true,
  "other-quote-delimiters": true,
  "pair-to-object": true,
  "single-quote-delimiters": true,
  "trailing-comma": true,
  "unescaped-double-quote": true,
  "unquoted-name": true,
  "wrong-colon": true,
  "wrong-comma": true,
} satisfies Record<
  Exclude<SyntaxEditKind, RepairAssumptionKind>,
  true
>) as readonly SyntaxEditKind[];

/** Rejected alone without a declared assumption, so they need no combinations. */
const ASSUMPTION_KINDS = Object.keys({
  comment: true,
  "documents-to-array": true,
  "line-break-in-text": true,
  "missing-line-quote": true,
  "missing-name-quote": true,
  "missing-outer-braces": true,
  "plain-property-word": true,
  "python-word": true,
} satisfies Record<RepairAssumptionKind, true>) as readonly RepairAssumptionKind[];

type Splice = readonly [start: number, end: number, replacement: string];

const toEdit = (
  [startOffset, endOffset, replacement]: Splice,
  kinds: readonly SyntaxEditKind[],
): SyntaxEdit => ({
  endOffset,
  kinds,
  replacement,
  startOffset,
  type:
    startOffset === endOffset ? "insert" : replacement === "" ? "remove" : "replace",
});

const verify = (original: string, edits: readonly SyntaxEdit[]) =>
  verifyRepairCandidate(original, applySyntaxEdits(original, edits), edits);

/** Every way to name the changes: one kind for each, or two for a joined one. */
const claims = (splices: readonly Splice[]): readonly (readonly SyntaxEdit[])[] =>
  splices.reduce<readonly (readonly SyntaxEdit[])[]>(
    (lists, splice) => {
      const pairs =
        splice[2].length < 2
          ? []
          : ALL_KINDS.flatMap((first) => ALL_KINDS.map((second) => [first, second]));
      const names = [...ALL_KINDS.map((kind) => [kind]), ...pairs];
      return lists.flatMap((list) =>
        names.map((kinds) => [...list, toEdit(splice, kinds)]),
      );
    },
    [[]],
  );

const FORGED: readonly (readonly [
  name: string,
  original: string,
  repaired: string,
  splices: readonly Splice[],
])[] = [
  // Values
  ["a new value", "[1,]", "[1,2]", [[3, 3, "2"]]],
  ["a grown number", "[1,]", "[10]", [[2, 3, "0"]]],
  ["a number written another way", "[1.0]", "[1]", [[2, 4, ""]]],
  ["a text written another way", '["a"]', '["\\u0061"]', [[2, 3, "\\u0061"]]],
  [
    "a number that becomes a text",
    "[1]",
    '["1"]',
    [
      [1, 1, '"'],
      [2, 2, '"'],
    ],
  ],
  ["two swapped values", "[1,2]", "[2,1]", [[1, 4, "2,1"]]],
  [
    "two swapped values, one by one",
    "[1,2]",
    "[2,1]",
    [
      [1, 2, "2"],
      [3, 4, "1"],
    ],
  ],
  [
    "a name swapped with its value",
    '{"a":"b"}',
    '{"b":"a"}',
    [
      [2, 3, "b"],
      [6, 7, "a"],
    ],
  ],
  ["a removed value", "[1,2]", "[1]", [[2, 4, ""]]],
  ["a removed unknown character", "[1,@]", "[1]", [[2, 4, ""]]],
  [
    "a text split by its own quotes",
    `['a","b']`,
    '["a","b"]',
    [
      [1, 2, '"'],
      [7, 8, '"'],
    ],
  ],
  ["a closed text", '["abc', '["abc"]', [[5, 5, '"]']]],
  ["a removed comment", "[1/* x */]", "[1]", [[2, 9, ""]]],
  ["a removed note at the end", "[1]# x", "[1]", [[3, 6, ""]]],
  ["a changed space inside a text", '["a b"]', '["a  b"]', [[3, 3, " "]]],
  ["a changed space outside the texts", "[1, 2]", "[1,2]", [[3, 4, ""]]],

  // Containers and roles
  ["a new empty object", "[1,]", "[1,{}]", [[3, 3, "{}"]]],
  [
    "a new list around a value",
    "[1,]",
    "[[1]]",
    [
      [1, 1, "["],
      [2, 3, "]"],
    ],
  ],
  [
    "an object that becomes a list",
    '{"a":1,}',
    '["a",1]',
    [
      [0, 1, "["],
      [4, 5, ","],
      [6, 8, "]"],
    ],
  ],
  [
    "a value moved into another list",
    '[["a"],"b",]',
    '[["a","b"]]',
    [
      [5, 6, ""],
      [10, 11, "]"],
    ],
  ],
  ["an emptied list", "[[1]", "[[],1]", [[2, 2, "],"]]],
  ["a closed empty list", "[[,1]", "[[],1]", [[2, 2, "]"]]],
  ["a removed extra closer", "[1]]", "[1]", [[3, 4, ""]]],
  ["a removed extra brace", '{"a":1}}', '{"a":1}', [[6, 7, ""]]],
  ["an emptied object", '{"a":{"b":1}', '{"a":{},"b":1}', [[6, 6, "},"]]],
  ["a removed empty list", "[1,[]]", "[1]", [[2, 5, ""]]],
  ["a list that becomes an object", "[[],1]", "[{},1]", [[1, 3, "{}"]]],
  [
    "a second document",
    '{"a":1} 2',
    '[{"a":1}, 2]',
    [
      [0, 0, "["],
      [7, 7, ","],
      [9, 9, "]"],
    ],
  ],

  // Commas and colons that nothing proves
  ["a comma between touching texts", '["a""b"]', '["a","b"]', [[4, 4, ","]]],
  ["a comma between touching values", '[1"b"]', '[1,"b"]', [[2, 2, ","]]],
  ["a colon between touching texts", '{"a""b"}', '{"a":"b"}', [[4, 4, ":"]]],
  [
    "a comma before a name without its colon",
    '{"a":1 "b" 2}',
    '{"a":1, "b": 2}',
    [
      [6, 6, ","],
      [10, 10, ":"],
    ],
  ],
  ["a comma away from its value", "[1  2]", "[1 , 2]", [[3, 3, ","]]],
  ["a colon away from its name", '{"a"  1}', '{"a" : 1}', [[5, 5, ":"]]],
  ["a removed comma before a value", "[,1]", "[1]", [[1, 2, ""]]],
  ["a removed comma between two values", "[1,,2]", "[1,2]", [[2, 3, ""]]],
  ["a removed comma that nothing precedes", "[,]", "[]", [[1, 2, ""]]],
  [
    "a cut list after its comma",
    "[1,",
    "[1]",
    [
      [2, 3, ""],
      [3, 3, "]"],
    ],
  ],

  // Separators
  ["a removed first comma of two", '{"a":1,,"b":2}', '{"a":1,"b":2}', [[6, 7, ""]]],
  [
    "two removed commas and a new one",
    '{"a":1,,"b":2}',
    '{"a":1,"b":2}',
    [
      [6, 6, ","],
      [6, 7, ""],
      [7, 8, ""],
    ],
  ],
  ["both commas in one edit", '{"a":1,,}', '{"a":1}', [[6, 8, ""]]],
  [
    "a removed comma behind a list item",
    "[1,,]",
    "[1]",
    [
      [2, 3, ""],
      [3, 4, ""],
    ],
  ],
  ["a list with both separators", "[1,5;2,5]", "[1,5,2,5]", [[4, 5, ","]]],
  ["a list with a comma behind a semicolon", "[1;2,3]", "[1,2,3]", [[2, 3, ","]]],
  ["the same in an inner list", '{"a":[[],1;2]}', '{"a":[[],1,2]}', [[10, 11, ","]]],
  [
    "a list with a semicolon and a missing comma",
    "[1;2 3]",
    "[1,2, 3]",
    [
      [2, 3, ","],
      [4, 4, ","],
    ],
  ],
  [
    "a list with a semicolon and a trailing comma",
    "[1;2,]",
    "[1,2]",
    [
      [2, 3, ","],
      [4, 5, ""],
    ],
  ],
  ["a removed semicolon", "[1;]", "[1]", [[2, 3, ""]]],
  ["a semicolon as a colon", '{"a";1}', '{"a":1}', [[4, 5, ":"]]],
  ["an equals sign as a comma", "[1=2]", "[1,2]", [[2, 3, ","]]],
  [
    "a semicolon before a name without its colon",
    '{"a":1;"b" 2}',
    '{"a":1,"b": 2}',
    [
      [6, 7, ","],
      [10, 10, ":"],
    ],
  ],
  [
    "a colon beside a removed equals sign",
    '{"a"=1}',
    '{"a":1}',
    [
      [4, 4, ":"],
      [4, 5, ""],
    ],
  ],
  [
    "half an arrow as a colon",
    '{"a"=>1}',
    '{"a":1}',
    [
      [4, 5, ":"],
      [5, 6, ""],
    ],
  ],
  ["a colon with a space", '{"a"=1}', '{"a": 1}', [[4, 5, ": "]]],
  ["a removed equals sign", '{"a":=1}', '{"a":1}', [[5, 6, ""]]],

  // Closers
  ["a closer away from its value", "[[1 ,2]", "[[1 ],2]", [[4, 4, "]"]]],
  ["a closer in front of one of its own kind", "[[1]", "[[1]]", [[3, 3, "]"]]],
  [
    "a closer away from its value, in front of one",
    '{"a":[1 }',
    '{"a":[1 ]}',
    [[8, 8, "]"]],
  ],
  ["a closer in an empty list", '{"a":[}', '{"a":[]}', [[6, 6, "]"]]],
  ["a closer in place of a comma", '{"a":[1,}', '{"a":[1]}', [[7, 8, "]"]]],
  [
    "a closer behind a removed comma",
    '{"a":[1,}',
    '{"a":[1]}',
    [
      [7, 8, ""],
      [8, 8, "]"],
    ],
  ],
  [
    "a list closed where an item may be lost",
    '{"a":[1,,"b":2}',
    '{"a":[1],"b":2}',
    [
      [7, 7, "]"],
      [8, 9, ""],
    ],
  ],
  [
    "a closer before a trailing comma",
    "[[1,]",
    "[[1]]",
    [
      [3, 3, "]"],
      [3, 4, ""],
    ],
  ],
  ["a closer before the last space", "[1 ", "[1] ", [[2, 2, "]"]]],

  // Names without quotes
  ["a renamed property", "{a:1}", '{"b":1}', [[1, 2, '"b"']]],
  ["a longer name", "{a:1}", '{"a ":1}', [[1, 2, '"a "']]],
  ["a name that can be null", "{null:1}", '{"null":1}', [[1, 5, '"null"']]],
  ["a name that can be a Python word", "{True:1}", '{"True":1}', [[1, 5, '"True"']]],
  ["a name that can be no number", "{NaN:1}", '{"NaN":1}', [[1, 4, '"NaN"']]],
  ["a number as a name", "{1:2}", '{"1":2}', [[1, 2, '"1"']]],
  ["two words as a name", "{a b:1}", '{"a b":1}', [[1, 4, '"a b"']]],
  ["a path as a name", "{a.b:1}", '{"a.b":1}', [[1, 4, '"a.b"']]],
  ["a word as a text", '{"a":John}', '{"a":"John"}', [[5, 9, '"John"']]],
  ["a name as a text", "[a:1]", '["a",1]', [[1, 3, '"a",']]],
  [
    "a name as a text, one by one",
    "[a:1]",
    '["a",1]',
    [
      [1, 2, '"a"'],
      [2, 3, ","],
    ],
  ],
  [
    "a name without its colon",
    "{a 1}",
    '{"a": 1}',
    [
      [1, 2, '"a"'],
      [2, 2, ":"],
    ],
  ],
  [
    "a name without its comma",
    '{"a":1 b:2}',
    '{"a":1, "b":2}',
    [
      [6, 6, ","],
      [7, 8, '"b"'],
    ],
  ],
  [
    "a name behind a semicolon",
    '{"a":1;b:2}',
    '{"a":1,"b":2}',
    [
      [6, 7, ","],
      [7, 8, '"b"'],
    ],
  ],

  // Numbers in another form
  ["a number with another sign", "[+1]", "[-1]", [[1, 3, "-1"]]],
  ["a number with another form", "[+1]", "[1.0]", [[1, 3, "1.0"]]],
  ["a number that lost its dot", "[.5]", "[5]", [[1, 3, "5"]]],
  ["a number with one more digit", "[.5]", "[0.50]", [[1, 3, "0.50"]]],
  ["a rounded number", "[+0.10000000000000000001]", "[0.1]", [[1, 24, "0.1"]]],
  ["a loose number that becomes a text", "[+1]", '["1"]', [[1, 3, '"1"']]],
  ["a number without its last digits", "[5.]", "[5]", [[1, 3, "5"]]],
  ["a number with new last digits", "[5.]", "[5.0]", [[1, 3, "5.0"]]],
  ["a number that lost a zero", "[01]", "[1]", [[1, 3, "1"]]],
  ["a number that lost a zero and a plus", "[+01]", "[1]", [[1, 4, "1"]]],
  ["a number with two signs", "[+-1]", "[-1]", [[1, 4, "-1"]]],
  ["a number with a plus and no first digit", "[+.5]", "[0.5]", [[1, 4, "0.5"]]],
  ...(
    [
      ["a sum of two numbers", "[1 +2]", "[1, 2]", 2, 3, 5, "2"],
      ["a sum with a text", '["x" +1]', '["x", 1]', 4, 5, 7, "1"],
      ["a sum with a list", "[[1] +2]", "[[1], 2]", 4, 5, 7, "2"],
      ["one number in two parts", "[1 .5]", "[1, 0.5]", 2, 3, 5, "0.5"],
    ] as const
  ).map(
    ([name, original, repaired, comma, start, end, written]) =>
      [
        name,
        original,
        repaired,
        [
          [comma, comma, ","],
          [start, end, written],
        ],
      ] as const,
  ),
  [
    "a comma behind a loose number",
    "[+1 2]",
    "[1, 2]",
    [
      [1, 3, "1"],
      [3, 3, ","],
    ],
  ],
  [
    "a sum as a pair",
    '"a" +1',
    '{"a": 1}',
    [
      [0, 0, "{"],
      [3, 3, ":"],
      [4, 6, "1"],
      [6, 6, "}"],
    ],
  ],

  // Characters around the values
  ["a mark that is not at the start", " \ufeff[1]", " [1]", [[1, 2, ""]]],
  ["a mark at the end", "[1]\ufeff", "[1]", [[3, 4, ""]]],
  ["a mark inside a text", '["\ufeffa"]', '["a"]', [[2, 3, ""]]],
  ["a removed space at the start", " [1]", "[1]", [[0, 1, ""]]],
  ["a removed non-breaking space", "[\u00a01]", "[1]", [[1, 2, ""]]],
  ["a non-breaking space as a line break", "[\u00a01]", "[\n1]", [[1, 2, "\n"]]],
  ["a non-breaking space in a text", '["a\u00a0b"]', '["a b"]', [[3, 4, " "]]],
  ["another wide space", "[\u20071]", "[ 1]", [[1, 2, " "]]],
  ["two parts of a number joined", "[1\u00a0234]", "[1234]", [[2, 3, ""]]],
  ["two parts of a number as two", "[1\u00a0234]", "[1, 234]", [[2, 3, ", "]]],
  [
    "two parts of a number as two, one by one",
    "[1\u00a0234]",
    "[1, 234]",
    [
      [2, 2, ","],
      [2, 3, " "],
    ],
  ],
  [
    "a lost value behind a comma",
    "[1,\u00a0]",
    "[1 ]",
    [
      [2, 3, ""],
      [3, 4, " "],
    ],
  ],
  ["a space behind a comma", "[1,\u00a02]", "[1, 2]", [[3, 4, " "]]],
  ["a space before a comma", "[1\u00a0,2]", "[1 ,2]", [[2, 3, " "]]],
  ["a lost value in a list", "[\u00a0]", "[ ]", [[1, 2, " "]]],
  ["a lost property", "{\u00a0}", "{ }", [[1, 2, " "]]],
  [
    "a colon at a non-breaking space",
    '{"a"\u00a01}',
    '{"a": 1}',
    [
      [4, 4, ":"],
      [4, 5, " "],
    ],
  ],
  ["two semicolons at the end", "[1];;", "[1]", [[3, 5, ""]]],
  [
    "two semicolons at the end, one by one",
    "[1];;",
    "[1]",
    [
      [3, 4, ""],
      [4, 5, ""],
    ],
  ],
  ["a semicolon at the end of an object", '{"a":1;}', '{"a":1}', [[6, 7, ""]]],
  ["a second value behind a semicolon", "1;2", "1", [[1, 3, ""]]],
  [
    "a fence of another language",
    "```js\n[1]\n```",
    "[1]",
    [
      [0, 6, ""],
      [9, 13, ""],
    ],
  ],
  [
    "a fence with text on its first line",
    "```json 5\n[1]\n```",
    "[1]",
    [
      [0, 10, ""],
      [13, 17, ""],
    ],
  ],
  [
    "a fence with text behind it",
    "```\n[1]\n```x",
    "[1]",
    [
      [0, 4, ""],
      [7, 12, ""],
    ],
  ],
  [
    "a fence with text before it",
    "x\n```\n[1]\n```",
    "[1]",
    [
      [0, 6, ""],
      [9, 13, ""],
    ],
  ],
  [
    "a fence that takes brackets with it",
    "```\n[1]\n```",
    "1",
    [
      [0, 5, ""],
      [6, 11, ""],
    ],
  ],

  // The closed list of structure changes, used where it does not belong
  [
    "a pair without a text",
    "1 2",
    "[1, 2]",
    [
      [0, 0, "["],
      [1, 1, ","],
      [3, 3, "]"],
    ],
  ],
  [
    "a pair that touches",
    '"a""b"',
    '["a","b"]',
    [
      [0, 0, "["],
      [3, 3, ","],
      [6, 6, "]"],
    ],
  ],
  [
    "a pair with a container",
    '"a" {}',
    '{"a": {}}',
    [
      [0, 0, "{"],
      [3, 3, ":"],
      [6, 6, "}"],
    ],
  ],
  [
    "a pair that lost its order of roles",
    '"a" "b"',
    '["a", "b"]',
    [
      [0, 0, "["],
      [3, 4, ", "],
      [7, 7, "]"],
    ],
  ],
  [
    "three values as a pair",
    '"a" 1 2',
    '["a", 1, 2]',
    [
      [0, 0, "["],
      [3, 3, ","],
      [5, 5, ","],
      [7, 7, "]"],
    ],
  ],
  [
    "last values that may be a sum",
    '{"a":1 +2}',
    '{"a":[1, 2]}',
    [
      [5, 5, "["],
      [6, 6, ","],
      [7, 9, "2]"],
    ],
  ],
  [
    "last values of an inner object",
    '{"o":{"a":1 2}}',
    '{"o":{"a":[1, 2]}}',
    [
      [10, 10, "["],
      [11, 11, ","],
      [13, 13, "]"],
    ],
  ],
  [
    "last values that are not the last",
    '{"a":1 2,"b":3}',
    '{"a":[1, 2],"b":3}',
    [
      [5, 5, "["],
      [6, 6, ","],
      [8, 8, "]"],
    ],
  ],
  [
    "last values that are not scalars",
    '{"a":[1] 2}',
    '{"a":[[1], 2]}',
    [
      [5, 5, "["],
      [8, 8, ","],
      [10, 10, "]"],
    ],
  ],
  [
    "a list around two documents",
    '{"x":1},{"a":1 2}',
    '[{"x":1},{"a":1}, 2]',
    [
      [0, 0, "["],
      [14, 14, "},"],
      [16, 17, "]"],
    ],
  ],
  [
    "a list around several documents",
    '{},"q",[],{"a":1 2}',
    '[{},"q",[],{"a":1}, 2]',
    [
      [0, 0, "["],
      [16, 16, "},"],
      [18, 19, "]"],
    ],
  ],
  [
    "only one last value",
    '{"a":1}',
    '{"a":[1]}',
    [
      [5, 5, "["],
      [6, 6, "]"],
    ],
  ],
  [
    "a list around an object that holds one value",
    '{"a":1}',
    '[{"a":1}]',
    [
      [0, 0, "["],
      [7, 7, "]"],
    ],
  ],
];

describe("forged repairs", () => {
  it.each(FORGED)(
    "rejects %s: %s to %s, whatever it claims to be",
    (_name, original, repaired, splices) => {
      const forged = claims(splices);

      expect(applySyntaxEdits(original, forged[0] ?? [])).toBe(repaired);
      expect(() => JSON.parse(repaired) as unknown).not.toThrow();
      for (const edits of forged) {
        expect(verify(original, edits).result, JSON.stringify(edits)).toBe("rejected");
      }
    },
    // Up to 300,000 claims for one repair.
    30_000,
  );

  it.each(FORGED)(
    "rejects %s: %s to %s, as an assumption that nobody declared",
    (_name, original, _repaired, splices) => {
      for (const kind of ASSUMPTION_KINDS) {
        const edits = splices.map((splice) => toEdit(splice, [kind]));
        expect(verify(original, edits).result, kind).toBe("rejected");
      }
    },
  );
});

type NamedSplice = readonly [...Splice, kind: SyntaxEditKind];

/** Both quotes of the text from `start` up to `end`, made double. */
const quotes = (
  start: number,
  end: number,
  kind: SyntaxEditKind,
  ...inner: readonly NamedSplice[]
): readonly NamedSplice[] => [
  [start, start + 1, '"', kind],
  ...inner,
  [end - 1, end, '"', kind],
];
const single = "single-quote-delimiters";
const other = "other-quote-delimiters";
const escapeQuote = (at: number): NamedSplice => [
  at,
  at + 1,
  '\\"',
  "unescaped-double-quote",
];

/** Changes of a text, with the best names that they could have. */
const FORGED_TEXTS: readonly (readonly [
  name: string,
  original: string,
  repaired: string,
  splices: readonly NamedSplice[],
])[] = [
  // Two texts that become one
  [
    "two texts with mixed quotes",
    `['a","b']`,
    `["a\\",\\"b"]`,
    quotes(1, 8, single, escapeQuote(3), escapeQuote(5)),
  ],
  [
    "two texts with a semicolon",
    `['a" ; "b']`,
    `["a\\" ; \\"b"]`,
    quotes(1, 10, single, escapeQuote(3), escapeQuote(7)),
  ],
  [
    "two curly texts with mixed quotes",
    '[“a","b”]',
    `["a\\",\\"b"]`,
    quotes(1, 8, other, escapeQuote(3), escapeQuote(5)),
  ],
  [
    "two texts in backticks with mixed quotes",
    '[`a"="b`]',
    `["a\\"=\\"b"]`,
    quotes(1, 8, other, escapeQuote(3), escapeQuote(5)),
  ],
  ["two curly texts with other marks", "[“a`,`b”]", '["a`,`b"]', quotes(1, 8, other)],
  ["two curly texts with single quotes", "[“a','b”]", `["a','b"]`, quotes(1, 8, other)],

  // Two texts with a missing comma as well
  [
    "two texts with only a space between them",
    `['a" "b']`,
    `["a\\" \\"b"]`,
    quotes(1, 8, single, escapeQuote(3), escapeQuote(5)),
  ],
  [
    "two texts that touch",
    `['a""b']`,
    `["a\\"\\"b"]`,
    quotes(1, 7, single, escapeQuote(3), escapeQuote(4)),
  ],
  [
    "two texts and a number",
    `['a" 1 "b']`,
    `["a\\" 1 \\"b"]`,
    quotes(1, 10, single, escapeQuote(3), escapeQuote(7)),
  ],
  [
    "two texts and several values",
    `['a" -1.5e3\u00a0true null "b']`,
    `["a\\" -1.5e3\u00a0true null \\"b"]`,
    quotes(1, 25, single, escapeQuote(3), escapeQuote(22)),
  ],
  [
    "two texts with two kinds of quotes",
    `[“a' "b”]`,
    `["a' \\"b"]`,
    quotes(1, 8, other, escapeQuote(5)),
  ],
  ["two texts with single quotes", "[“a' 'b”]", `["a' 'b"]`, quotes(1, 8, other)],
  ["two texts in backticks", "[`a' 'b`]", `["a' 'b"]`, quotes(1, 8, other)],
  ["two curly texts in single quotes", "['a”,“b']", '["a”,“b"]', quotes(1, 8, single)],
  ["two apostrophes beside a comma", "['a’, ‘b']", '["a’, ‘b"]', quotes(1, 9, single)],
  [
    "two texts and a number with a plus",
    `['a" +1 "b']`,
    `["a\\" +1 \\"b"]`,
    quotes(1, 11, single, escapeQuote(3), escapeQuote(8)),
  ],
  [
    "a normal text that may be two, behind another one",
    `['a'  "b“,'c"]`,
    `["a",  "b“,'c"]`,
    [...quotes(1, 4, single), [4, 4, ",", "missing-comma"]],
  ],
  [
    "a normal text that may be two, in front of another one",
    `["b“ 1 'c" “a”]`,
    `["b“ 1 'c", "a"]`,
    [[10, 10, ",", "missing-comma"], ...quotes(11, 14, other)],
  ],

  // Quotes that do not belong together
  ["a curly quote with a straight one", '{“a":1}', '{"a":1}', [[1, 2, '"', other]]],
  ["two kinds of curly quotes", "[“a’]", '["a"]', quotes(1, 4, other)],
  ["two closing quotes", "[”a”]", '["a"]', quotes(1, 4, other)],
  ["a low quote", "[„a”]", '["a"]', quotes(1, 4, other)],
  ["an apostrophe inside its quotes", "[‘it’s’]", '["it’s"]', quotes(1, 7, other)],
  ["a text inside a text", "[“a “b””]", '["a “b”"]', quotes(1, 8, other)],
  [
    "a text that ends in front of a letter",
    "[‘it’s, 1]",
    '["it"s, 1]',
    quotes(1, 5, other),
  ],
  ["a template with a value", "[`${x}`]", '["${x}"]', quotes(1, 7, other)],
  [
    "a curly text over two lines",
    "[“a\nb”]",
    '["a\\nb"]',
    quotes(1, 6, other, [3, 4, "\\n", "control-character"]),
  ],

  // Characters that mean something else afterwards
  [
    "a line break as an escape",
    '["a\nb"]',
    '["a\\nb"]',
    [[3, 4, "\\n", "control-character"]],
  ],
  [
    "a line break in single quotes",
    "['a\rb']",
    '["a\\rb"]',
    quotes(1, 6, single, [3, 4, "\\r", "control-character"]),
  ],
  [
    "a tab as another escape",
    '["a\tb"]',
    '["a\\nb"]',
    [[3, 4, "\\n", "control-character"]],
  ],
  ["a tab as a space", '["a\tb"]', '["a b"]', [[3, 4, " ", "control-character"]]],
  ["a removed tab", '["a\tb"]', '["ab"]', [[3, 4, "", "control-character"]]],
  [
    "a tab written in an unusual way",
    '["a\tb"]',
    '["a\\u0009b"]',
    [[3, 4, "\\u0009", "control-character"]],
  ],
  [
    "a tab behind a backslash",
    '["\\\t"]',
    '["\\\\t"]',
    [[3, 4, "\\t", "control-character"]],
  ],
  [
    "a letter as an escape",
    '["a\tb"]',
    '["\\u0061\\tb"]',
    [
      [2, 3, "\\u0061", "control-character"],
      [3, 4, "\\t", "control-character"],
    ],
  ],
  [
    "a new character beside a real change",
    '["a\tb"]',
    '["a\\t\\tb"]',
    [[3, 4, "\\t\\t", "control-character"]],
  ],
  [
    "a double quote that becomes a single one",
    `['a"b']`,
    `["a'b"]`,
    quotes(1, 6, single, [3, 4, "'", "unescaped-double-quote"]),
  ],
  [
    "a removed double quote",
    `['a"b']`,
    '["ab"]',
    quotes(1, 6, single, [3, 4, "", "unescaped-double-quote"]),
  ],
  [
    "an escaped quote that is escaped again",
    `['a\\"b']`,
    `["a\\\\"b"]`,
    quotes(1, 7, single, [4, 5, '\\"', "unescaped-double-quote"]),
  ],
  [
    "an escaped single quote in curly quotes",
    "[“a\\'b”]",
    `["a'b"]`,
    quotes(1, 7, other, [3, 5, "'", "escaped-single-quote"]),
  ],
  [
    "an escaped single quote in double quotes",
    `["a\\'b"]`,
    `["a'b"]`,
    [[3, 5, "'", "escaped-single-quote"]],
  ],
  [
    "a removed backslash",
    `['a\\\\b']`,
    '["a\\b"]',
    quotes(1, 7, single, [3, 5, "\\", "escaped-single-quote"]),
  ],
  [
    "an unknown escape that loses its backslash",
    `['a\\qb']`,
    '["aqb"]',
    quotes(1, 7, single, [3, 5, "q", "escaped-single-quote"]),
  ],

  // Changes outside a text
  [
    "quotes around a word",
    "[abc]",
    '["abc"]',
    [
      [1, 1, '"', other],
      [4, 4, '"', other],
    ],
  ],
];

describe("forged changes of a text", () => {
  const named = (splices: readonly NamedSplice[]): readonly SyntaxEdit[] =>
    splices.map(([start, end, text, kind]) => toEdit([start, end, text], [kind]));

  it.each(FORGED_TEXTS)("rejects %s: %j", (_name, original, repaired, splices) => {
    const edits = named(splices);

    expect(applySyntaxEdits(original, edits)).toBe(repaired);
    expect(verify(original, edits).result).toBe("rejected");
  });

  it.each(FORGED_TEXTS)(
    "rejects %s, whatever each change claims to be: %j",
    (_name, original, _repaired, splices) => {
      splices.forEach((_, changed) => {
        for (const kind of ALL_KINDS) {
          const edits = named(
            splices.map(([start, end, text, own], index) => [
              start,
              end,
              text,
              index === changed ? kind : own,
            ]),
          );
          expect(verify(original, edits).result, JSON.stringify(edits)).toBe(
            "rejected",
          );
        }
      });
    },
  );

  it("rejects a text that keeps one of its quotes", () => {
    expect(verify("['a']", named([[1, 2, '"', single]])).result).toBe("rejected");
  });

  it("rejects a changed text that nothing names", () => {
    const edits = named([[3, 4, "\\t", "control-character"]]);

    expect(verify('["a\tb"]', edits).result).toBe("verified");
    for (const repaired of ['["a\\tB"]', '["a\\t b"]', '["A\\tb"]']) {
      expect(verifyRepairCandidate('["a\tb"]', repaired, edits).result).toBe(
        "rejected",
      );
    }
  });
});

const candidatesOf = (input: string): readonly RepairCandidate[] => {
  const result = analyzeJsonRepair(input);
  if (result.kind === "manual") throw new Error(`${input} is manual`);
  return result.kind === "ambiguous" ? result.choices : [result.candidate];
};

describe("a genuine repair", () => {
  type Inputs = readonly (readonly [
    input: string,
    kinds: readonly (readonly (readonly SyntaxEditKind[])[])[],
  ])[];
  const EXACT: Inputs = [
    ["[1 2]", [[["missing-comma"]]]],
    ['{"a" 1}', [[["missing-colon"]]]],
    ["[1,]", [[["trailing-comma"]]]],
    ["['a']", [[["single-quote-delimiters"], ["single-quote-delimiters"]]]],
    ['{"a":[1 ', [[["missing-closing-delimiter"]]]],
    [
      "[[1 2]",
      [
        [["missing-closing-delimiter", "missing-comma"]],
        [["missing-comma"], ["missing-closing-delimiter"]],
      ],
    ],
    [
      "'a' 1",
      (["pair-to-object", "pair-to-array"] as const).map((pair) => [
        [pair],
        ["single-quote-delimiters"],
        ["single-quote-delimiters"],
        [pair],
        [pair],
      ]),
    ],
    [
      '{"a":1 2}',
      (["last-values-to-array", "object-and-value-to-array"] as const).map((kind) => [
        [kind],
        [kind],
        [kind],
      ]),
    ],
    ['{"a"=1}', [[["wrong-colon"]]]],
    ['{"a"=>1}', [[["wrong-colon"]]]],
    ['{"a":1;"b"=2}', [[["wrong-comma"], ["wrong-colon"]]]],
    ["[1;2]", [[["wrong-comma"]]]],
    ['{"a":1,,"b":2}', [[["extra-comma"]]]],
    ['{"a":1,,,}', [[["trailing-comma"], ["extra-comma"], ["extra-comma"]]]],
    ['{"a":[1}', [[["missing-inner-delimiter"]]]],
    ['[{"a":{"b":1]', [[["missing-inner-delimiter"]]]],
    ['{"a":[1;2}', [[["wrong-comma"], ["missing-inner-delimiter"]]]],
    ['{"a":[[1,2]}', [[["missing-inner-delimiter"]], [["missing-closing-delimiter"]]]],
    [
      "[[1;2]",
      [
        [["wrong-comma"], ["missing-closing-delimiter"]],
        [["missing-closing-delimiter"], ["wrong-comma"]],
      ],
    ],
    ["[“a”]", [[[other], [other]]]],
    ["{`a` 1}", [[[other], [other], ["missing-colon"]]]],
    ["{a:1}", [[["unquoted-name"]]]],
    [
      "{a=1,,b\u00a0:2",
      [
        [
          ["unquoted-name"],
          ["wrong-colon"],
          ["extra-comma"],
          ["unquoted-name"],
          ["non-breaking-space"],
          ["missing-closing-delimiter"],
        ],
      ],
    ],
    [
      "{x:{a:1,b:2}",
      [
        [
          ["unquoted-name"],
          ["unquoted-name"],
          ["unquoted-name"],
          ["missing-closing-delimiter"],
        ],
        [
          ["unquoted-name"],
          ["unquoted-name"],
          ["missing-closing-delimiter"],
          ["unquoted-name"],
        ],
      ],
    ],
    ["\ufeff[1];", [[["byte-order-mark"], ["final-semicolon"]]]],
    ["[\u00a01]", [[["non-breaking-space"]]]],
    ["```json\n[1]\n```", [[["code-fence"], ["code-fence"]]]],
    [
      '\ufeff"a" 1',
      (["pair-to-object", "pair-to-array"] as const).map((pair) => [
        ["byte-order-mark"],
        [pair],
        [pair],
        [pair],
      ]),
    ],
  ];
  const REWRITTEN: Inputs = [
    ['["a\tb"]', [[["control-character"]]]],
    [`['a"b']`, [[[single], ["unescaped-double-quote"], [single]]]],
    [`['a\\'b']`, [[[single], ["escaped-single-quote"], [single]]]],
    ['[‘a"b’]', [[[other], ["unescaped-double-quote"], [other]]]],
    ['["\t" 1]', [[["control-character"], ["missing-comma"]]]],
    ["[.5]", [[["number-form"]]]],
    ["[-.5]", [[["number-form"]]]],
    ["[+1.50e+3]", [[["number-form"]]]],
    ["{a:+1", [[["unquoted-name"], ["number-form"], ["missing-closing-delimiter"]]]],
    [
      '"\t" 1',
      (["pair-to-object", "pair-to-array"] as const).map((pair) => [
        [pair],
        ["control-character"],
        [pair],
        [pair],
      ]),
    ],
  ];
  const INPUTS: Inputs = [...EXACT, ...REWRITTEN];

  it.each(INPUTS)("names the kind of each change: %s", (input, kinds) => {
    const named = candidatesOf(input).map(({ edits }) =>
      edits.map((edit) => edit.kinds),
    );

    expect(named).toHaveLength(kinds.length);
    expect(named).toEqual(expect.arrayContaining([...kinds]));
  });

  it.each(REWRITTEN)("is verified with the same meaning: %s", (input) => {
    for (const candidate of candidatesOf(input)) {
      expect(candidate.verification).toEqual({
        dataPreserved: true,
        preservation: "same-meaning",
        result: "verified",
      });
    }
  });

  it.each(EXACT)("is verified with its exact source: %s", (input) => {
    for (const candidate of candidatesOf(input)) {
      expect(candidate.verification).toEqual({
        dataPreserved: true,
        preservation: "exact-source",
        result: "verified",
      });
    }
  });

  it.each(INPUTS)("is rejected when a change names another kind: %s", (input) => {
    for (const { edits } of candidatesOf(input)) {
      edits.forEach((edit, changed) => {
        for (const kinds of [[], ...ALL_KINDS.map((kind) => [kind])]) {
          if (kinds.join() === edit.kinds.join()) continue;
          const renamed = edits.map((other, index) =>
            index === changed ? { ...edit, kinds } : other,
          );
          expect(verify(input, renamed).result, JSON.stringify(renamed)).toBe(
            "rejected",
          );
        }
      });
    }
  });

  it.each(INPUTS)("is rejected when a change is left out: %s", (input) => {
    for (const { edits } of candidatesOf(input)) {
      edits.forEach((_, left) => {
        const fewer = edits.filter((_edit, index) => index !== left);
        expect(verify(input, fewer).result).toBe("rejected");
      });
    }
  });
});

describe("the changes themselves", () => {
  const comma = toEdit([2, 3, ""], ["trailing-comma"]);

  it("must say what they do", () => {
    expect(verify("[1,]", [{ ...comma, type: "replace" }]).result).toBe("rejected");
  });

  it("must explain the whole text", () => {
    for (const repaired of ["[1] ", " [1]", "[1 ]"]) {
      expect(verifyRepairCandidate("[1,]", repaired, [comma]).result).toBe("rejected");
    }
    expect(verifyRepairCandidate("[1,]", "[1]", [comma]).result).toBe("verified");
  });

  it("must do something", () => {
    const nothing = toEdit([1, 1, ""], []);

    expect(verify("[1,]", [comma]).result).toBe("verified");
    expect(verify("[1,]", [nothing, comma]).result).toBe("rejected");
  });

  it("must stand in the order of the text", () => {
    const inOrder = [
      toEdit([3, 4, ""], ["trailing-comma"]),
      toEdit([5, 6, ""], ["trailing-comma"]),
    ];

    expect(verify("[[1,],]", inOrder).result).toBe("verified");
    expect(verify("[[1,],]", [...inOrder].reverse()).result).toBe("rejected");
  });

  it("never put a structure change beside another repair", () => {
    const original = '{"a":0 "b":1 2}';
    const edits = [
      toEdit([6, 6, ","], ["missing-comma"]),
      toEdit([11, 11, "["], ["last-values-to-array"]),
      toEdit([12, 12, ","], ["last-values-to-array"]),
      toEdit([14, 14, "]"], ["last-values-to-array"]),
    ];

    expect(applySyntaxEdits(original, edits)).toBe('{"a":0, "b":[1, 2]}');
    expect(verify(original, edits).result).toBe("rejected");
  });
});
