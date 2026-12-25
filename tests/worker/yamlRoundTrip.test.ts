import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

import { convertToYaml } from "../../src/worker/converters";

const yamlOf = (json: string): string => {
  const result = convertToYaml(json, 1);
  if (result.kind !== "converted") throw new Error(result.message);
  return result.document.text;
};

const expectSameValue = (value: unknown) => {
  const json = JSON.stringify(value);
  const yaml = yamlOf(json);
  // Compared as text: Node 26 JSON.parse can mix up escaped keys between calls.
  expect(JSON.stringify(load(yaml))).toBe(json);
};

const RISKY = [
  "...",
  "... x",
  "---",
  "--- x",
  "\n",
  "\n\n",
  "\n  a",
  "  a\nb",
  " \n x",
  "\ta\nb",
  "\n\ta",
  " ",
  "a\n",
  "a\n\n",
  "a \nb ",
  `${"word ".repeat(30)}\n\tindented ${"word ".repeat(30)}`,
  `${"word ".repeat(30)}\t${"word ".repeat(30)}`,
];

describe("YAML round trip", () => {
  it.each(RISKY)("reads %j back as the same string", (value) => {
    for (const shape of [value, [value], { a: value }, { a: { b: [value] } }]) {
      expectSameValue(shape);
    }
  });

  it.each(RISKY.concat("... a"))("reads the key %j back", (key) => {
    expectSameValue({ [key]: 1, b: 2 });
    expectSameValue({ b: 2, [key]: [1] });
    expectSameValue([{ [key]: {} }]);
  });

  // A YAML 1.1 reader takes these as numbers unless they are quoted.
  it.each([
    "1_0",
    "1__",
    "+1_000",
    "-0b1_0",
    "0x_1",
    "0_7",
    "1_0.5",
    "1.5_0e+3",
    "._1",
    ".5_",
    "190:20_0",
  ])("quotes %s as a value and as a key", (text) => {
    expect(yamlOf(JSON.stringify({ [text]: text }))).toMatch(
      /^(['"]).*\1: (['"]).*\2\n$/u,
    );
  });

  it.each(["_1", "a_b", "1_a", "snake_case_1", "...more"])(
    "leaves %s unquoted",
    (text) => {
      expect(yamlOf(JSON.stringify([text]))).toBe(`- ${text}\n`);
    },
  );

  it("reads random documents back as the same value", () => {
    let seed = 1;
    const random = (limit: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const pick = <T>(items: readonly T[]): T => items[random(items.length)] as T;
    const atoms = [
      ...Array.from("a1_.-:?#,[]{}&*!|>'\"%@`~=<+ \t\n\r\\"),
      "\u0000",
      "\u007f",
      "\u0085",
      "\u00a0",
      "\u2028",
      "\ufeff",
      "\ud800",
      "\u{1f600}",
      "...",
      "---",
      "<<",
      "null",
      "true",
      ": ",
      " #",
      "- ",
      "\n  ",
      "word ".repeat(20),
    ];
    const text = (): string =>
      Array.from({ length: random(7) }, () => pick(atoms)).join("");
    const value = (depth: number): unknown => {
      const kind = random(depth > 3 ? 3 : 5);
      if (kind === 0 || kind === 1) return text();
      if (kind === 2) return pick([0, -1.5, 1e21, true, false, null, [], {}]);
      const size = random(4);
      if (kind === 3) return Array.from({ length: size }, () => value(depth + 1));
      return Object.fromEntries(
        Array.from({ length: size }, () => [text(), value(depth + 1)]),
      );
    };

    for (let round = 0; round < 4_000; round += 1) expectSameValue(value(0));
  }, 60_000);
});

describe("YAML output limit", () => {
  const nested = (depth: number, count: number): string =>
    `${"[".repeat(depth)}${Array<number>(count).fill(1).join(",")}${"]".repeat(depth)}`;
  const message =
    "Cannot convert to YAML: the output would pass 50 MB, because the input is nested too deeply or is too large.";

  it.each([
    ["deep arrays", nested(1_000, 60_000)],
    [
      "deep multi-line strings",
      nested(1_000, 1).replace("1", `"${"a\\n".repeat(50_000)}"`),
    ],
    [
      "deep folded strings",
      nested(1_000, 1).replace("1", `"${"word ".repeat(400_000)}"`),
    ],
  ])(
    "refuses %s before dumping",
    (_name, json) => {
      expect(convertToYaml(json, 1)).toEqual({ kind: "refused", message });
    },
    5_000,
  );

  it("converts deep data that stays under the limit", () => {
    expect(convertToYaml(nested(100, 1_000), 1).kind).toBe("converted");
  });
});
