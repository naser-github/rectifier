import { describe, expect, it, vi } from "vitest";

import { MAX_DIAGNOSTICS } from "../../src/domain/diagnostics";
import * as candidates from "../../src/engine/repair/candidates";
import { MAX_REPAIR_CHANGES } from "../../src/engine/repair/limits";
import { parseDiagnostics } from "../../src/worker/diagnostics";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { brokenJsonCases } from "../fixtures/broken-json-cases";

const validate = (text: string) => {
  const step = handleWorkerRequest(createInitialWorkerState(), {
    id: "1",
    kind: "set-source",
    source: { revision: 1, text },
  });
  if (step.response.kind !== "source-validated") throw new Error("validation");
  const analyze = () => {
    const next = handleWorkerRequest(step.state, {
      id: "2",
      kind: "analyze-repair",
      revision: 1,
    });
    if (next.response.kind !== "repair-analysis-complete") throw new Error("analysis");
    return next.response.analysis;
  };
  return {
    analyze,
    diagnostics: step.response.diagnostics,
    errors: step.response.diagnostics.filter((d) => d.reliability === "confirmed"),
    hasUncertainErrors: step.response.hasUncertainErrors,
    isEligible: step.response.eligibility.isEligible,
  };
};

const summary = (text: string) =>
  validate(text).errors.map((d) => [d.code, d.position.offset, d.repairState]);

describe("every reliably located error", () => {
  it("can repair a missing comma beside extra ones", () => {
    const text = '{"a":1 "b":2,,}';

    expect(summary(text)).toEqual([
      ["json.missing-comma", 7, "eligible"],
      ["json.trailing-comma", 12, "eligible"],
      ["json.value-expected", 13, "eligible"],
    ]);
    expect(validate(text).analyze().kind).toBe("safe");
  });

  it("reports both missing commas", () => {
    expect(summary('{"a":1 "b":2 "c":3}')).toEqual([
      ["json.missing-comma", 7, "eligible"],
      ["json.missing-comma", 13, "eligible"],
    ]);
  });

  it.each([
    ["{'a':1}", 1],
    ["{'name':'john'}", 2],
    ["[1,]", 1],
    ['{"a" 1}', 1],
    ['{"a":[1', 1],
    ['"name" "John"', 1],
    ['{"a":1 2}', 1],
  ])("reports no false extra errors for %s", (text, count) => {
    const { errors, analyze } = validate(text);
    expect(errors).toHaveLength(count);
    expect(errors.every((d) => d.repairState === "eligible")).toBe(true);
    expect(analyze().kind).not.toBe("manual");
  });

  it("gives each error a message and an explanation", () => {
    for (const error of validate("{'a':1 \"b\":01,}").errors) {
      expect(error.message).not.toBe("");
      expect(error.explanation?.length).toBeGreaterThan(20);
    }
  });

  it("keeps going past an extra comma and a missing value", () => {
    expect(summary('[1,,2 {"a":}]').map(([code]) => code)).toEqual([
      "json.value-expected",
      "json.missing-comma",
      "json.value-expected",
    ]);
  });
});

describe("each error has its own repair status", () => {
  it.each([
    '{"a":1 "b":01}',
    '{"a":1 "b":tru}',
    "[1 2, @]",
    '{"a":1 "b":2} // note, @\n@',
    '{"a":1 "b":2,,} @',
  ])("separates repairable and manual errors in %s", (text) => {
    const { errors, analyze } = validate(text);
    const states = new Set(errors.map((d) => d.repairState));
    expect(states).toEqual(new Set(["blocked", "manual"]));
    // What the status says is what analysis really does.
    expect(analyze().kind).toBe("manual");
  });

  it("calls only what needs an assumption likely", () => {
    const { errors, analyze } = validate('{"a":1 "b":2} // note');
    expect(errors.map((d) => d.repairState)).toEqual(["eligible", "likely"]);
    expect(analyze().kind).toBe("likely");
  });

  it.each(["{'jhon'}", "[1}", "[1,", '{"a":1} {}', "01", '"abc', ""])(
    "never calls %j repairable",
    (text) => {
      const { errors, analyze } = validate(text);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.map((d) => d.repairState)).not.toContain("eligible");
      expect(analyze().kind).toBe("manual");
    },
  );

  it("never creates a candidate during validation", () => {
    const generate = vi.spyOn(candidates, "generateVerifiedRepairCandidates");
    validate('{"a":1 "b":2,}');
    expect(generate).not.toHaveBeenCalled();
    generate.mockRestore();
  });
});

describe("text without any order", () => {
  it.each([",]", ", ]", ",,]", ",]}"])("starts with a wrong comma in %j", (text) => {
    expect(validate(text).errors[0]).toMatchObject({
      code: "json.value-expected",
      position: { offset: 0 },
      repairState: "manual",
    });
  });

  it("reports the comma in the place of a value once", () => {
    expect(summary('{"a":,]')).toEqual([
      ["json.value-expected", 5, "manual"],
      ["json.value-expected", 6, "manual"],
    ]);
  });

  it.each(['{"a":1;,"b":1 2}', "{;:1 1}", "{:1 2}"])(
    "does not enable the button for the last two values of %j",
    (text) => {
      const { errors, isEligible } = validate(text);

      expect(isEligible).toBe(false);
      expect(errors.map((d) => d.repairState)).not.toContain("eligible");
    },
  );

  it("never throws, and the button agrees with the errors", () => {
    const pieces = [
      ...Array.from("{}[]:,;="),
      "=>",
      "1",
      '"a"',
      "'b'",
      "“c”",
      "x",
      "@",
      '"',
      "# ",
      "/* */",
      "True",
    ];
    // A fixed seed, so that a failure can be repeated.
    let seed = 6;
    const next = (limit: number): number => {
      seed = (Math.imul(seed, 48_271) >>> 0) % 2_147_483_647;
      return seed % limit;
    };

    for (let count = 0; count < 20_000; count += 1) {
      const text = Array.from(
        { length: 1 + next(8) },
        () => (pieces[next(pieces.length)] ?? "") + (next(2) === 0 ? " " : ""),
      ).join("");
      const { errors, isEligible } = validate(text);
      const isRepairable = errors.some(
        (d) => d.repairState === "eligible" || d.repairState === "likely",
      );

      // The button is enabled for a lone name such as {'b'}, only to explain it.
      if (!/'b'\s*\}/u.test(text)) {
        expect(isRepairable, text).toBe(isEligible);
      }
    }
  }, 30_000);
});

describe("hasUncertainErrors", () => {
  it.each([
    [
      "the user's example",
      brokenJsonCases.find((row) => row.id === 60)?.input ?? "",
      false,
    ],
    ["a broken value behind a broken structure", "[1} @", true],
    ["a trailing comma", '{"a":1,}', false],
    ["valid JSON", '{"a":1}', false],
  ])("tells whether errors may follow in %s", (_name, text, expected) => {
    expect(validate(text).hasUncertainErrors).toBe(expected);
  });

  it("is set when the only uncertain error is number 10,001", () => {
    const text = `[${Array(MAX_DIAGNOSTICS - 1)
      .fill("01")
      .join(",")}} @`;

    const { diagnostics, errors, hasUncertainErrors } = validate(text);

    expect(diagnostics).toHaveLength(MAX_DIAGNOSTICS);
    // The list is cut in front of the uncertain one.
    expect(errors).toHaveLength(MAX_DIAGNOSTICS);
    expect(hasUncertainErrors).toBe(true);
    expect(validate(text.replace(" @", "")).hasUncertainErrors).toBe(false);
  });

  it("is set past the repair limits as well", () => {
    const text = `[1} @ ${"0 ".repeat(MAX_REPAIR_CHANGES + 2)}`;

    const { errors, hasUncertainErrors } = validate(text);

    expect(errors.map((d) => d.position.offset)).toEqual([2]);
    expect(hasUncertainErrors).toBe(true);
  }, 30_000);
});

describe("uncertain locations", () => {
  it("does not confirm anything an unclosed string has swallowed", () => {
    expect(summary('{"a":"abc}').map(([code]) => code)).toEqual([
      "json.unexpected-end-of-string",
    ]);
  });

  it("marks lexical errors after a broken structure as uncertain", () => {
    const diagnostics = parseDiagnostics("[1} @");
    expect(diagnostics.map((d) => [d.position.offset, d.reliability])).toEqual([
      [2, "confirmed"],
      [4, "uncertain-follow-on"],
    ]);
  });

  it("does not guess a comma between broken words", () => {
    expect(parseDiagnostics("[hello world]").map((d) => d.code)).toEqual([
      "json.invalid-symbol",
      "json.invalid-symbol",
    ]);
  });

  it("finds errors after a comment and keeps // inside strings", () => {
    expect(summary('["//x" /* c\n */ 2]').map(([code]) => code)).toEqual([
      "json.invalid-comment",
      "json.missing-comma",
    ]);
  });
});

describe("thousands of errors", () => {
  it("lists at most the first MAX_DIAGNOSTICS", () => {
    const text = `[${'{"a":1,},'.repeat(MAX_DIAGNOSTICS + 5)}01]`;
    const { errors } = validate(text);
    expect(errors).toHaveLength(MAX_DIAGNOSTICS);
    // The manual error beyond the cut still counts.
    expect(errors[0]?.repairState).toBe("blocked");
  });
});
