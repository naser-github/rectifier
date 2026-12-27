import { describe, expect, it } from "vitest";

import type { SyntaxEdit, SyntaxEditKind } from "../../src/domain/repair";
import {
  analyzeJsonRepair,
  classifyRepairEligibility,
} from "../../src/engine/repair/analyzeJson";
import { createSyntaxRepairCandidates } from "../../src/engine/repair/rules";
import { tokenizeRepairInput } from "../../src/engine/repair/tokenizer";
import { verifyRepairCandidate } from "../../src/engine/repair/verifyCandidate";

const DIAGNOSTIC_CODES = [
  "json.missing-closing-delimiter",
  "json.missing-colon",
  "json.missing-comma",
  "json.single-quote-delimiters",
  "json.trailing-comma",
];

const edit = (
  type: SyntaxEdit["type"],
  startOffset: number,
  endOffset: number,
  replacement: string,
  kind: SyntaxEditKind,
): SyntaxEdit => ({ endOffset, kinds: [kind], replacement, startOffset, type });

const expectRejected = (
  original: string,
  repaired: string,
  edits: readonly SyntaxEdit[],
  reason: string,
): void => {
  expect(verifyRepairCandidate(original, repaired, edits)).toMatchObject({
    dataPreserved: false,
    reason,
    result: "rejected",
  });
};

describe("verifier always compares data", () => {
  it("rejects an inserted value although the edits replay", () => {
    expectRejected(
      "[1,]",
      "[1,2]",
      [edit("insert", 3, 3, "2", "missing-comma")],
      "data-fingerprint-changed",
    );
  });

  it("rejects a replacement that grows a number although the edits replay", () => {
    expectRejected(
      "[1,]",
      "[10]",
      [edit("replace", 2, 3, "0", "trailing-comma")],
      "data-fingerprint-changed",
    );
  });

  it("never calls a quote replacement safe when it splits a string", () => {
    for (const input of [`['a","b']`, `{'a':'x","admin":"true'}`]) {
      expect(analyzeJsonRepair(input).kind, input).toBe("manual");
    }
  });
});

describe("verifier checks the declared edits", () => {
  const removeComma = edit("remove", 6, 7, "", "trailing-comma");

  it("rejects text that the edits do not produce", () => {
    expectRejected(
      '{"a":1,}',
      '{"a":2}',
      [removeComma],
      "edits-do-not-match-candidate",
    );
    expectRejected('{"a":1,}', '{"a":1}', [], "edits-do-not-match-candidate");
  });

  it.each([
    ["overlapping", [removeComma, removeComma]],
    ["out of range", [removeComma, edit("insert", 99, 99, "", "missing-comma")]],
    ["negative", [edit("remove", -2, -1, "", "trailing-comma"), removeComma]],
    ["reversed", [edit("replace", 7, 6, "", "trailing-comma")]],
    ["fractional", [edit("remove", 6.5, 7, "", "trailing-comma")]],
  ])("rejects %s edits", (_name, edits) => {
    expectRejected('{"a":1,}', '{"a":1}', edits, "edits-do-not-match-candidate");
  });

  it("still accepts the matching edit", () => {
    expect(verifyRepairCandidate('{"a":1,}', '{"a":1}', [removeComma]).result).toBe(
      "verified",
    );
  });
});

describe("unknown characters", () => {
  it("cannot be removed", () => {
    expect(
      verifyRepairCandidate("[1,@]", "[1]", [
        edit("remove", 2, 4, "", "trailing-comma"),
      ]).result,
    ).toBe("rejected");
  });

  it("make full analysis manual", () => {
    expect(analyzeJsonRepair("[1,@]").kind).toBe("manual");
  });

  it.each(["\u00a0", "\ufeff", "\u2028", "\v", "@", "\u{1f600}"])(
    "are explicit tokens: %j",
    (char) => {
      expect(tokenizeRepairInput(`[1,${char}]`)).toContainEqual(
        expect.objectContaining({ kind: "unknown", source: char }),
      );
      expect(analyzeJsonRepair(`[1,${char}]`).kind).toBe("manual");
    },
  );
});

const MALFORMED = [
  "01",
  "1-2",
  "truefalse",
  "1.2.3",
  "1.",
  "1e",
  "-",
  "NaN",
  "nullx",
  "1true",
  "@",
  "é1",
];

const CONTEXTS: readonly (readonly [string, (value: string) => string])[] = [
  ["object value", (v) => `{"a":${v}}`],
  ["array", (v) => `[${v}]`],
  ["beside a trailing comma", (v) => `{"a":${v},}`],
  ["beside a missing comma", (v) => `{"a":${v} "b":2}`],
  ["beside a missing colon", (v) => `{"a" ${v}}`],
  ["beside a missing closer", (v) => `[${v}`],
  ["beside single quotes", (v) => `{'a':${v}}`],
];

const expectOneToken = (value: string): void => {
  const kind = value === "@" ? "unknown" : "invalid";

  for (const [, build] of CONTEXTS) {
    expect(tokenizeRepairInput(build(value))).toContainEqual(
      expect.objectContaining({ kind, source: value }),
    );
  }
};

describe.each(MALFORMED)("malformed token %s", (value) => {
  it("is one protected token", () => {
    expectOneToken(value);
  });

  it.each(CONTEXTS)("is not eligible: %s", (_name, build) => {
    for (const diagnosticCode of DIAGNOSTIC_CODES) {
      const input = build(value);

      expect(
        classifyRepairEligibility({ diagnosticCode, input }).isEligible,
        diagnosticCode,
      ).toBe(false);
    }
  });

  it.each(CONTEXTS)("is manual: %s", (_name, build) => {
    expect(analyzeJsonRepair(build(value)).kind).toBe("manual");
    expect(createSyntaxRepairCandidates(build(value))).toHaveLength(0);
  });
});

describe.each([
  ["+1", "1"],
  [".5", "0.5"],
])("number in another form %s", (value, written) => {
  const repaired: Readonly<Record<string, string | undefined>> = {
    array: `[${written}]`,
    "beside a missing closer": `[${written}]`,
    "beside a missing colon": `{"a": ${written}}`,
    // The comma may stand for a sum, or split one number.
    "beside a missing comma": undefined,
    "beside a trailing comma": `{"a":${written}}`,
    "beside single quotes": `{"a":${written}}`,
    "object value": `{"a":${written}}`,
  };

  it("is one protected token", () => {
    expectOneToken(value);
  });

  it.each(CONTEXTS)("is safe, except beside a missing comma: %s", (name, build) => {
    const input = build(value);
    const expected = repaired[name];
    const analysis = analyzeJsonRepair(input);

    expect(Object.keys(repaired)).toContain(name);
    expect(analysis.kind).toBe(expected === undefined ? "manual" : "safe");
    expect(analysis.kind === "safe" ? analysis.candidate.repairedText : undefined).toBe(
      expected,
    );
    for (const diagnosticCode of DIAGNOSTIC_CODES) {
      expect(
        classifyRepairEligibility({ diagnosticCode, input }).isEligible,
        diagnosticCode,
      ).toBe(expected !== undefined);
    }
  });
});

describe("unterminated strings", () => {
  it("cannot be closed by an edit", () => {
    expectRejected(
      '["abc',
      '["abc"]',
      [edit("insert", 5, 5, '"]', "missing-closing-delimiter")],
      "data-fingerprint-changed",
    );
  });
});

describe("a comma with no value before it", () => {
  it.each(["[,]", "{,}", '{"a":[,]}'])("is not a trailing comma: %s", (input) => {
    expect(analyzeJsonRepair(input).kind).toBe("manual");
  });
});
