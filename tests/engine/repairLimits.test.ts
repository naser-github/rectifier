import { describe, expect, it } from "vitest";

import {
  analyzeJsonRepair,
  classifyRepairEligibility,
} from "../../src/engine/repair/analyzeJson";
import {
  findRepairLimitBreach,
  MAX_REPAIR_CHANGES,
  MAX_REPAIR_DEPTH,
} from "../../src/engine/repair/limits";
import { parseDiagnostics } from "../../src/worker/diagnostics";

const TEN_MB = 10 * 1024 * 1024;
const eligibility = (input: string) =>
  classifyRepairEligibility({ diagnosticCode: "json.missing-comma", input });

describe("very long strings", () => {
  it.each([
    ["plain", "x".repeat(TEN_MB - 20)],
    ["escaped", "\\n".repeat(TEN_MB / 2 - 20)],
    ["astral", "\u{10000}".repeat(TEN_MB / 4 - 20)],
  ])(
    "repairs beside a 10 MB %s string",
    (_name, content) => {
      const input = `{"a":"${content}/" "b":1}`;

      expect(eligibility(input).isEligible).toBe(true);
      expect(analyzeJsonRepair(input).kind).toBe("safe");
      expect(parseDiagnostics(input).map((error) => error.code)).toEqual([
        "json.missing-comma",
      ]);
    },
    30_000,
  );

  it("reads a 10 MB unquoted word of astral letters", () => {
    const input = `[${"\u{10000}a".repeat(TEN_MB / 3)}]`;

    expect(eligibility(input).isEligible).toBe(false);
  }, 30_000);
});

describe("repair limits", () => {
  const overDepth = "[".repeat(MAX_REPAIR_DEPTH + 1);
  const overChanges = `[${"1 ".repeat(MAX_REPAIR_CHANGES + 2)}]`;

  it.each([
    ["nesting", overDepth],
    ["missing commas", overChanges],
    ["single-quoted strings", `[${"'a',".repeat(MAX_REPAIR_CHANGES + 1)}1]`],
    ["extra commas", ",".repeat(MAX_REPAIR_CHANGES + 2)],
    ["junk characters", `[${"@".repeat(MAX_REPAIR_CHANGES + 1)}]`],
    ["10 MB of openers", "[".repeat(TEN_MB)],
  ])(
    "asks for manual editing past the limit: %s",
    (_name, input) => {
      expect(analyzeJsonRepair(input)).toMatchObject({
        kind: "manual",
        reason: "unsupported-syntax",
      });
      expect(eligibility(input).isEligible).toBe(false);

      const errors = parseDiagnostics(input);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every((error) => error.repairState === "manual")).toBe(true);
    },
    30_000,
  );

  it("still lists the first errors of a document past the change limit", () => {
    const errors = parseDiagnostics(overChanges);

    expect(errors.length).toBeGreaterThan(9_000);
    expect(errors[0]).toMatchObject({
      code: "json.missing-comma",
      position: { column: 4, line: 1 },
    });
  }, 30_000);

  it("allows exactly the limits", () => {
    expect(findRepairLimitBreach("[".repeat(MAX_REPAIR_DEPTH))).toBeNull();
    expect(
      findRepairLimitBreach(`[${"1 ".repeat(MAX_REPAIR_CHANGES + 1)}]`),
    ).toBeNull();
  });

  it("does not count strings or comments as changes", () => {
    const words = "a b ".repeat(MAX_REPAIR_CHANGES);

    expect(findRepairLimitBreach(`["${words}"]`)).toBeNull();
    expect(findRepairLimitBreach(`[1] // ${words}`)).toBeNull();
    expect(findRepairLimitBreach(`/* ${words} */ [1]`)).toBeNull();
  });

  it.each([
    ["a # comment", '# "\n'],
    ["a // comment", '// "\n'],
    ["curly quotes", '[“ " ”,\n'],
    ["a curly apostrophe in a comment", "# don’t\n"],
  ])(
    "counts the errors behind a quote that %s hides",
    (_name, start) => {
      const input = `${start}[${"0 ".repeat(MAX_REPAIR_CHANGES + 2)}]`;

      expect(findRepairLimitBreach(input)?.limit).toBe("changes");
      const errors = parseDiagnostics(input);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every((error) => error.repairState === "manual")).toBe(true);
    },
    30_000,
  );

  it.each([
    ["tabs in a text", '"', "\t", '"'],
    ["double quotes in single quotes", "'", '"a', "'"],
    ["escaped single quotes", "'", "\\'", "'"],
    ["double quotes in curly quotes", "“", '"a', "”"],
    ["tabs in backticks", "`", "\t", "`"],
  ])(
    "counts %s",
    (_name, open, item, close) => {
      const build = (count: number) => `[${open}${item.repeat(count)}${close}]`;
      const isMarked = open !== '"';
      const input = build(MAX_REPAIR_CHANGES + 1);

      expect(findRepairLimitBreach(input)?.limit).toBe("changes");
      expect(eligibility(input).isEligible).toBe(false);
      expect(analyzeJsonRepair(input)).toMatchObject({ reason: "unsupported-syntax" });
      expect(parseDiagnostics(input)).toMatchObject([
        { code: "json.too-many-errors", position: { offset: 1 } },
      ]);
      // The two quotes are one change.
      const allowed = build(MAX_REPAIR_CHANGES - (isMarked ? 1 : 0));
      expect(findRepairLimitBreach(allowed)).toBeNull();
    },
    30_000,
  );

  it("does not count what stands in a text that no repair takes", () => {
    const tabs = "\t".repeat(MAX_REPAIR_CHANGES + 1);

    expect(findRepairLimitBreach(`["${tabs}\\q"]`)).toBeNull();
    expect(findRepairLimitBreach(`["${tabs}`)).toBeNull();
    expect(findRepairLimitBreach(`[‘${tabs}’s’]`)).toBeNull();
  });

  it("counts line breaks in a closed text, and the changes made before", () => {
    const breaks = (count: number): string => `["${"\n".repeat(count)}"]`;

    expect(findRepairLimitBreach(breaks(MAX_REPAIR_CHANGES))).toBeNull();
    expect(findRepairLimitBreach(breaks(MAX_REPAIR_CHANGES + 1))?.limit).toBe(
      "changes",
    );
    expect(findRepairLimitBreach("[1;1;1]", MAX_REPAIR_CHANGES - 2)).toBeNull();
    expect(findRepairLimitBreach("[1;1;1]", MAX_REPAIR_CHANGES - 1)?.limit).toBe(
      "changes",
    );
  }, 30_000);

  it.each([
    ["wrong commas", "1;"],
    ["wrong quotes", "“a”,"],
    ["comments", "#\n"],
    ["Python words", "None,"],
  ])(
    "counts %s",
    (_name, item) => {
      const input = `[${item.repeat(MAX_REPAIR_CHANGES + 1)}1]`;

      expect(findRepairLimitBreach(input)?.limit).toBe("changes");
    },
    30_000,
  );

  it("reads many opening marks without a closing one in one pass", () => {
    const input = `[${"“a, ".repeat(400_000)}1]`;

    expect(findRepairLimitBreach(input)).toBeNull();
    expect(parseDiagnostics(input)[0]?.position.offset).toBe(1);
  }, 5_000);

  it("does not limit valid JSON", () => {
    const depth = MAX_REPAIR_DEPTH + 1;
    const valid = `${"[".repeat(depth)}${"]".repeat(depth)}`;

    expect(parseDiagnostics(valid)).toEqual([]);
    expect(analyzeJsonRepair(valid)).toMatchObject({ reason: "valid-json" });
  });
});
