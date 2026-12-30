import { describe, expect, it, vi } from "vitest";

import { analyzeJsonRepair } from "../../src/engine/repair/analyzeJson";
import * as candidates from "../../src/engine/repair/candidates";
import { applySyntaxEdits } from "../../src/engine/repair/applyCandidate";
import { MAX_REPAIR_CHANGES } from "../../src/engine/repair/limits";
import * as verifier from "../../src/engine/repair/verifyCandidate";
import { assume, change } from "../fixtures/madeUpLikelyRules";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";

const validate = (text: string) => {
  const { response } = handleWorkerRequest(createInitialWorkerState(), {
    id: "validate",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (response.kind !== "source-validated") throw new Error(response.kind);
  return response;
};

const kind = "plain-property-word";
const reserved = [
  "true",
  "false",
  "null",
  "none",
  "nil",
  "undefined",
  "nan",
  "inf",
  "infinity",
];
const refused = [
  ...reserved.flatMap((word) => [
    word,
    word.toUpperCase(),
    word.charAt(0).toUpperCase() + word.slice(1),
  ]),
  ...reserved.flatMap((left) => reserved.map((right) => left + right.toUpperCase())),
  "xtrue",
  "falsex",
  "nuxll",
  "rue",
  "fale",
  "nul",
  "frue",
  "falsx",
  "nUxl",
  "ture",
  "flase",
  "nUll",
  "nUllL",
  "nlul",
];

const manual = [
  "{a:b}",
  '{"a"=John}',
  '{"a" John}',
  '{"a":John',
  '{"a":John\n"Smith"}',
  '{"a":John\n',
  '{"a":John,}',
  '{"a":John,"b":2 "c":3}',
  '{"a":John,"b":"cut}',
  '{"a":John,"b":"one\ntwo"}',
  '{"a":John,"b":True}',
  "{'a':John}",
  '{"a":John,"b":"bad\\q"}',
  '{"a":John,"b":01}',
  '{"a":John,"b":[1,2}',
  '{"a":John /* note */}',
  '{"a":John}// note',
  '\ufeff{"a":John}',
  '```json\n{"a":John}\n```',
  '{"a":John\u00a0}',
  '{"a":John,"a":2}',
  '{"a":John,"\\u0061":2}',
  '{"a":John,"b":{"x":2,"x":3}}',
  "[John]",
  '[{"a":John},Jane]',
  '{"a":[John]}',
  '{"a":John Smith}',
  '{"a":John2}',
  '{"a":John_Doe}',
  '{"a":John-Doe}',
  '{"a":José}',
  '{"a":John,"b":nan}',
  '{"a":John}{}',
];

describe("plain words as property values", () => {
  it("preserves unrelated source and declares every word, even in nested objects", () => {
    const input =
      ' \n[{"a": John \r\n, "b": {"a":\tJane\n}, "c": "John", "n": 1e+25, "f":false}] ';
    const analysis = analyzeJsonRepair(input);
    expect(analysis.kind).toBe("likely");
    if (analysis.kind !== "likely") return;
    expect(analysis.candidate.repairedText).toBe(
      ' \n[{"a": "John" \r\n, "b": {"a":\t"Jane"\n}, "c": "John", "n": 1e+25, "f":false}] ',
    );
    expect(analysis.candidate.assumptions).toEqual(
      ["John", "Jane"].map((word) => ({
        endOffset: input.indexOf(word) + word.length,
        kind,
        startOffset: input.indexOf(word),
      })),
    );
    expect(analysis.candidate.verification).toEqual({
      dataPreserved: false,
      preservation: "with-assumptions",
      result: "verified",
    });
  });

  it("reports the same words and enables Repair JSON without generating or verifying a candidate", () => {
    const generate = vi.spyOn(candidates, "generateVerifiedRepairCandidates");
    const verify = vi.spyOn(verifier, "verifyRepairCandidate");
    try {
      const response = validate('{"a":John,\n"b":Jane}');
      expect(response.eligibility).toMatchObject({ isEligible: true, ruleId: kind });
      expect(response.hasUncertainErrors).toBe(false);
      expect(response.diagnostics).toMatchObject([
        {
          message: 'The word "John" may be text.',
          position: { offset: 5 },
          repairState: "likely",
        },
        {
          message: 'The word "Jane" may be text.',
          position: { offset: 15 },
          repairState: "likely",
        },
      ]);
      expect(generate).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
      expect(response).not.toHaveProperty("candidate");
    } finally {
      generate.mockRestore();
      verify.mockRestore();
    }
  });

  it.each(["b", "yes", "tr", "trueish", "number", "John"])(
    "reads %s as text",
    (word) => {
      expect(analyzeJsonRepair(`{"a":${word}}`)).toMatchObject({
        candidate: { repairedText: `{"a":"${word}"}` },
        kind: "likely",
      });
    },
  );

  it("refuses every word one letter away from a literal", () => {
    const letters = "abcdefghijklmnopqrstuvwxyz";
    for (const literal of ["true", "false", "null"]) {
      for (let at = 0; at <= literal.length; at += 1) {
        const before = literal.slice(0, at);
        const after = literal.slice(at);
        const words = Array.from(letters).flatMap((letter) => [
          before + letter + after,
          before + letter + after.slice(1),
        ]);
        words.push(before + after.slice(1));
        words.push(before + after.charAt(1) + after.charAt(0) + after.slice(2));
        for (const word of words.filter((word) => word !== literal)) {
          const input = `{"a":${word}}`;
          const end = 5 + word.length;
          expect(analyzeJsonRepair(input).kind, word).toBe("manual");
          const edits = [change(5, end, `"${word}"`, kind)];
          expect(
            verifier.verifyRepairCandidate(
              input,
              applySyntaxEdits(input, edits),
              edits,
              [assume(kind, 5, end)],
            ).result,
            word,
          ).toBe("rejected");
        }
      }
    }
  });

  it.each(manual)("keeps %j manual", (input) => {
    expect(validate(input).eligibility.isEligible).toBe(false);
    expect(analyzeJsonRepair(input).kind).toBe("manual");
  });

  it("preserves the old repair when a word only looks unquoted inside a string", () => {
    const input = '{"a":"something, \\"b\\": John}","c":2,}';
    expect(analyzeJsonRepair(input)).toMatchObject({
      candidate: {
        assumptions: [],
        repairedText: input.slice(0, -2) + "}",
      },
      kind: "safe",
    });
  });

  it("refuses words beyond the existing change limit", () => {
    const input = `[${'{"a":b},'.repeat(MAX_REPAIR_CHANGES)}{"a":b}]`;
    expect(validate(input).eligibility.isEligible).toBe(false);
    const analysis = analyzeJsonRepair(input);
    expect(analysis.kind).toBe("manual");
    expect(analysis.kind === "manual" && analysis.guidance).toContain(
      "too many errors",
    );
  });

  it.each(refused)("never reads %s as text", (word) => {
    const input = `{"a":${word}}`;
    const oldLiterals = ["true", "false", "null", "True", "False", "None"];
    if (oldLiterals.includes(word)) {
      expect(analyzeJsonRepair(input)).toMatchObject(
        ["true", "false", "null"].includes(word)
          ? { kind: "manual", reason: "valid-json" }
          : { candidate: { assumptions: [{ kind: "python-word" }] }, kind: "likely" },
      );
    } else {
      expect(validate(input).eligibility.isEligible).toBe(false);
      expect(analyzeJsonRepair(input).kind).toBe("manual");
    }
  });

  it.each([
    ...refused.map((word) => [`{"a":${word}}`, word] as const),
    ['{"a":John,"\\u0061":1}', "John"],
    ['{"a":John,"b":{"x":1,"x":2}}', "John"],
    ['{"a":"hello \\John}', "John"],
    ["[John,1]", "John"],
    ["{John:1}", "John"],
  ] as const)("rejects quoting %s with a forged assumption for %s", (input, word) => {
    const start = input.indexOf(word);
    const end = start + word.length;
    const edits = [change(start, end, `"${word}"`, kind)];
    const repaired = applySyntaxEdits(input, edits);

    expect(() => {
      JSON.parse(repaired);
    }).not.toThrow();
    expect(
      verifier.verifyRepairCandidate(input, repaired, edits, [assume(kind, start, end)])
        .result,
    ).toBe("rejected");
  });

  it("rejects forged replacement, missing assumption, or mixed repairs", () => {
    const input = '{"a":John}';
    const analysis = analyzeJsonRepair(input);
    if (analysis.kind !== "likely") throw new Error(analysis.kind);
    const { edits, assumptions, repairedText } = analysis.candidate;
    expect(verifier.verifyRepairCandidate(input, repairedText, edits).result).toBe(
      "rejected",
    );

    const [edit] = edits;
    if (edit === undefined) throw new Error("Missing edit");
    const changedWord = [{ ...edit, replacement: '"Jane"' }];
    expect(
      verifier.verifyRepairCandidate(
        input,
        applySyntaxEdits(input, changedWord),
        changedWord,
        assumptions,
      ).result,
    ).toBe("rejected");

    // Each repair is right alone, but they never go together, in either order.
    for (const text of ['{"a":John,"b":True}', '{"b":True,"a":John}']) {
      const parts = [
        { kind, word: "John", written: '"John"' },
        { kind: "python-word", word: "True", written: "true" },
      ] as const;
      const placed = parts
        .map((part) => ({ ...part, start: text.indexOf(part.word) }))
        .sort((left, right) => left.start - right.start);
      const both = placed.map((part) =>
        change(part.start, part.start + 4, part.written, part.kind),
      );
      expect(
        verifier.verifyRepairCandidate(
          text,
          applySyntaxEdits(text, both),
          both,
          placed.map((part) => assume(part.kind, part.start, part.start + 4)),
        ).result,
        text,
      ).toBe("rejected");
    }

    const noCloser = input.slice(0, -1);
    const mixed = [
      ...edits,
      {
        endOffset: noCloser.length,
        startOffset: noCloser.length,
        type: "insert",
        kinds: ["missing-closing-delimiter"],
        replacement: "}",
      },
    ] as const;
    expect(
      verifier.verifyRepairCandidate(noCloser, repairedText, mixed, assumptions).result,
    ).toBe("rejected");
  });
});
