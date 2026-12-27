/**
 * What the verifier accepts of a repair with assumptions. The checks are made up, so
 * this tests the frame around them. Each real check brings its own forged repairs.
 */
import { describe, expect, it, vi } from "vitest";

import type { RepairAssumption, SyntaxEdit } from "../../src/domain/repair";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";
import { assume, change } from "../fixtures/madeUpLikelyRules";

vi.mock("../../src/engine/repair/assumptionChecks", async () => {
  const { MADE_UP_CHECKS } = await import("../fixtures/madeUpLikelyRules");
  return { ASSUMPTION_CHECKS: MADE_UP_CHECKS };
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

const ACCEPTED: readonly (readonly [
  name: string,
  original: string,
  repaired: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
])[] = [
  [
    "a word",
    "[True]",
    "[true]",
    [change(1, 5, "true", "python-word")],
    [assume("python-word", 1, 5)],
  ],
  [
    "a comment that touches both values, and the comma between them",
    "[1/* x */2]",
    "[1, 2]",
    [change(2, 2, ",", "missing-comma"), change(2, 9, " ", "comment")],
    [assume("comment", 2, 9)],
  ],
  [
    "comments at the start, at the end, and in a row",
    "/*a*//*b*/ [1] /*c*/",
    "   [1]  ",
    [
      change(0, 5, " ", "comment"),
      change(5, 10, " ", "comment"),
      change(15, 20, " ", "comment"),
    ],
    [assume("comment", 0, 5), assume("comment", 5, 10), assume("comment", 15, 20)],
  ],
  [
    "a text without its end, with the comma behind it",
    '["a\n2]',
    '["a",\n2]',
    [change(3, 3, '"', "missing-line-quote"), change(3, 3, ",", "missing-comma")],
    [assume("missing-line-quote", 1, 3)],
  ],
  [
    "line breaks and another change inside one text",
    '["a\nb\tc\n"]',
    '["a\\nb\\tc\\n"]',
    [
      change(3, 4, "\\n", "line-break-in-text"),
      change(5, 6, "\\t", "control-character"),
      change(7, 8, "\\n", "line-break-in-text"),
    ],
    [assume("line-break-in-text", 1, 9)],
  ],
  [
    "a line break in a text in other quotes",
    "['a\n\"b\\'']",
    '["a\\n\\"b\'"]',
    [
      change(1, 2, '"', "single-quote-delimiters"),
      change(3, 4, "\\n", "line-break-in-text"),
      change(4, 5, '\\"', "unescaped-double-quote"),
      change(6, 8, "'", "escaped-single-quote"),
      change(8, 9, '"', "single-quote-delimiters"),
    ],
    [assume("line-break-in-text", 1, 9)],
  ],
  [
    "an assumed value beside a safe repair",
    "{'a': None,}",
    '{"a": null}',
    [
      change(1, 2, '"', "single-quote-delimiters"),
      change(3, 4, '"', "single-quote-delimiters"),
      change(6, 10, "null", "python-word"),
      change(10, 11, "", "trailing-comma"),
    ],
    [assume("python-word", 6, 10)],
  ],
];

describe("a repair with declared assumptions", () => {
  it.each(ACCEPTED)("accepts %s", (_name, original, repaired, edits, assumptions) => {
    expect(applySyntaxEdits(original, edits)).toBe(repaired);
    expect(verify(original, edits, assumptions)).toEqual({
      dataPreserved: false,
      preservation: "with-assumptions",
      result: "verified",
    });
  });

  it.each(ACCEPTED)("rejects %s without one of its assumptions", (...row) => {
    const [, original, , edits, assumptions] = row;
    assumptions.forEach((missing) => {
      const declared = assumptions.filter((assumption) => assumption !== missing);
      expect(verify(original, edits, declared).result).toBe("rejected");
    });
  });

  it.each(ACCEPTED)("rejects %s with an assumption of another kind", (...row) => {
    const [, original, , edits, assumptions] = row;
    const other = assumptions.map((assumption) => ({
      ...assumption,
      kind: "missing-name-quote" as const,
    }));
    expect(verify(original, edits, other).result).toBe("rejected");
  });
});

describe("a forged repair with assumptions", () => {
  const WORD = change(1, 5, "true", "python-word");
  const ASSUMED = assume("python-word", 1, 5);

  it.each<
    readonly [
      name: string,
      original: string,
      edits: readonly SyntaxEdit[],
      assumptions: readonly RepairAssumption[],
    ]
  >([
    [
      "another value than the assumption means",
      "[True]",
      [change(1, 5, "false", "python-word")],
      [ASSUMED],
    ],
    [
      "a second word that is not declared",
      "[True,None]",
      [WORD, change(6, 10, "null", "python-word")],
      [ASSUMED],
    ],
    [
      "the same assumption twice",
      "[True,None]",
      [WORD, change(6, 10, "null", "python-word")],
      [ASSUMED, ASSUMED],
    ],
    [
      "assumptions in the wrong order",
      "[True,None]",
      [WORD, change(6, 10, "null", "python-word")],
      [assume("python-word", 6, 10), ASSUMED],
    ],
    ["an assumption that changes nothing", "[true]", [], [ASSUMED]],
    [
      "an assumption next to a safe repair that does not need it",
      "[1,]",
      [change(2, 3, "", "trailing-comma")],
      [assume("python-word", 1, 2)],
    ],
    [
      "a comment inside a text",
      '["/*a*/",]',
      [change(2, 7, " ", "comment"), change(8, 9, "", "trailing-comma")],
      [assume("comment", 2, 7)],
    ],
    [
      "a comment that takes a value with it",
      "[1/*a*/,2/*b*/]",
      [change(2, 14, " ", "comment")],
      [assume("comment", 2, 14)],
    ],
    [
      "an edit that reaches out of the assumed range",
      "[True ]",
      [change(1, 6, "true", "python-word")],
      [ASSUMED],
    ],
    [
      "the assumed text under the name of another change",
      "[True]",
      [change(1, 5, "true", "unquoted-name")],
      [ASSUMED],
    ],
    [
      "the end of a text under the name of a comma",
      '["a\n]',
      [change(3, 3, '"', "missing-comma")],
      [assume("missing-line-quote", 1, 3)],
    ],
    [
      "a change inside an assumed text without a kind",
      '["a\nb\tc"]',
      [
        change(3, 4, "\\n", "line-break-in-text"),
        { ...change(5, 6, "\\t", "control-character"), kinds: [] },
      ],
      [assume("line-break-in-text", 1, 8)],
    ],
    [
      "a change inside an assumed text with its kind twice",
      '["a\nb\tc"]',
      [
        change(3, 4, "\\n", "line-break-in-text"),
        {
          ...change(5, 6, "\\t", "control-character"),
          kinds: ["control-character", "control-character"],
        },
      ],
      [assume("line-break-in-text", 1, 8)],
    ],
    [
      "a tab inside an assumed text under the name of a quote",
      '["a\nb\tc"]',
      [
        change(3, 4, "\\n", "line-break-in-text"),
        change(5, 6, "\\t", "unescaped-double-quote"),
      ],
      [assume("line-break-in-text", 1, 8)],
    ],
    [
      "a tab inside an assumed text under the name of the assumption",
      '["a\nb\tc"]',
      [
        change(3, 4, "\\n", "line-break-in-text"),
        change(5, 6, "\\t", "line-break-in-text"),
      ],
      [assume("line-break-in-text", 1, 8)],
    ],
    ["an empty range", "[True]", [WORD], [assume("python-word", 1, 1), ASSUMED]],
    ["a range past the end", "[True]", [WORD], [assume("python-word", 1, 50)]],
    [
      "an assumed value behind an extra comma of a list",
      "[1,True]",
      [
        change(2, 3, "", "trailing-comma"),
        { ...change(3, 7, "true", "python-word"), kinds: ["python-word"] },
      ],
      [assume("python-word", 3, 7)],
    ],
  ])("rejects %s", (_name, original, edits, assumptions) => {
    expect(verify(original, edits, assumptions).result).toBe("rejected");
  });

  it("rejects quotes in the middle of an assumed text, and under a wrong name", () => {
    const original = "['a\nb']";
    const quotes = (kind: "other-quote-delimiters" | "single-quote-delimiters") => [
      change(1, 2, '"', kind),
      change(3, 4, "\\n", "line-break-in-text"),
      change(5, 6, '"', kind),
    ];
    const assumptions = [assume("line-break-in-text", 1, 6)];
    const right = quotes("single-quote-delimiters");
    expect(verify(original, right, assumptions).result).toBe("verified");
    const wrong = quotes("other-quote-delimiters");
    expect(verify(original, wrong, assumptions).result).toBe("rejected");
  });

  it("rejects mixed quotes around an assumed text", () => {
    expect(
      verify(
        "['a' \"b\n]",
        [
          change(1, 2, '"', "single-quote-delimiters"),
          change(3, 4, '"', "single-quote-delimiters"),
          change(4, 4, ",", "missing-comma"),
          change(7, 7, '"', "missing-line-quote"),
        ],
        [assume("missing-line-quote", 5, 7)],
      ).result,
    ).toBe("rejected");
  });
});
