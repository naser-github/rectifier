/**
 * Forged repairs. The search never makes them, so only the verifier can stop
 * them. A step that adds a kind of change adds its forged repairs here.
 */
import { describe, expect, it } from "vitest";

import type {
  RepairCandidate,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../src/domain/repair";
import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";

// An object, so that a new kind cannot be forgotten here.
const ALL_KINDS = Object.keys({
  "last-values-to-array": true,
  "missing-closing-delimiter": true,
  "missing-colon": true,
  "missing-comma": true,
  "object-and-value-to-array": true,
  "pair-to-array": true,
  "pair-to-object": true,
  "single-quote-delimiters": true,
  "trailing-comma": true,
} satisfies Record<SyntaxEditKind, true>) as readonly SyntaxEditKind[];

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

  // Closers
  ["a closer away from its value", "[[1 ,2]", "[[1 ],2]", [[4, 4, "]"]]],
  ["a closer in front of a closer", '{"a":[1}', '{"a":[1]}', [[7, 7, "]"]]],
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
  );
});

const candidatesOf = (input: string): readonly RepairCandidate[] => {
  const result = analyzeJsonRepair(input);
  if (result.kind === "manual") throw new Error(`${input} is manual`);
  return result.kind === "safe" ? [result.candidate] : result.choices;
};

describe("a genuine repair", () => {
  const INPUTS: readonly (readonly [
    input: string,
    kinds: readonly (readonly (readonly SyntaxEditKind[])[])[],
  ])[] = [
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
  ];

  it.each(INPUTS)("names the kind of each change: %s", (input, kinds) => {
    const named = candidatesOf(input).map(({ edits }) =>
      edits.map((edit) => edit.kinds),
    );

    expect(named).toHaveLength(kinds.length);
    expect(named).toEqual(expect.arrayContaining([...kinds]));
  });

  it.each(INPUTS)("is verified with its exact source: %s", (input) => {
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
