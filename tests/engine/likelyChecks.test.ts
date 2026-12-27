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
  "python-word": true,
} satisfies Record<RepairAssumptionKind, true>) as readonly RepairAssumptionKind[];

describe("the real assumption checks", () => {
  it.each(KINDS.filter((kind) => ASSUMPTION_CHECKS[kind] === undefined))(
    "reject %s, which has no check yet",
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
