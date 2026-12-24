import { load as yamlLoad } from "js-yaml";
import { describe, expect, it } from "vitest";

import type { ConversionFormat, WorkerResponse } from "../../src/domain/workerProtocol";
import {
  createInitialWorkerState,
  handleWorkerRequest,
} from "../../src/worker/json.worker";
import { generateDeepNestedJson } from "../fixtures/createLargeJson";

const FORMATS = ["yaml", "xml", "csv"] as const;
const BIG = "12345678901234567890";

const convert = (text: string, format: ConversionFormat): WorkerResponse => {
  const loaded = handleWorkerRequest(createInitialWorkerState(), {
    id: "set",
    kind: "set-source",
    source: { revision: 1, text },
  });
  return handleWorkerRequest(loaded.state, {
    id: format,
    kind: "convert",
    format,
    revision: 1,
  }).response;
};

const converted = (text: string, format: ConversionFormat): string => {
  const response = convert(text, format);
  if (response.kind !== "conversion-complete") {
    throw new Error(response.kind === "failed" ? response.message : response.kind);
  }
  return response.result.text;
};

describe("exact conversions through the worker", () => {
  it.each(FORMATS)("keeps a large integer identical in %s, also nested", (format) => {
    const text = `{"n":${BIG},"deep":{"list":[{"m":${BIG}}]}}`;

    expect(converted(text, format).split(BIG)).toHaveLength(3);
  });

  it("keeps key order in YAML", () => {
    expect(converted('{"b":1,"10":2}', "yaml")).toBe("b: 1\n'10': 2\n");
  });

  it("keeps key order in XML", () => {
    const text = converted('{"b":1,"10":2}', "xml");

    expect(text.indexOf("<b>1</b>")).toBeGreaterThanOrEqual(0);
    // "10" is not a valid XML name, so it is kept in a `name` attribute (D2).
    expect(text.indexOf("<b>1</b>")).toBeLessThan(
      text.indexOf('<item name="10">2</item>'),
    );
  });

  it("keeps key order in CSV, also across rows", () => {
    expect(converted('{"b":1,"10":2}', "csv")).toBe("b,10\n1,2");
    expect(converted('[{"b":1},{"10":2,"b":3}]', "csv")).toBe("b,10\n1,\n3,2");
  });

  it("keeps number spelling in CSV cells and nested array cells", () => {
    expect(converted('{"a":1.0,"b":[1e400,-0,{"c":1.50}]}', "csv")).toBe(
      'a,b\n1.0,"[1e400,-0,{""c"":1.50}]"',
    );
  });

  it("keeps number spelling in XML", () => {
    expect(converted('{"a":1.0,"b":1e400}', "xml")).toContain("<a>1.0</a>");
    expect(converted('{"a":1.0,"b":1e400}', "xml")).toContain("<b>1e400</b>");
  });

  it.each([
    ["1e3", "1.0e+3"],
    ["1.0e3", "1.0e+3"],
    ["1E5", "1.0E+5"],
    ["-2e-3", "-2.0e-3"],
    ["-0", "-0"],
    ["1.0", "1.0"],
    ["1.5e+2", "1.5e+2"],
    [BIG, BIG],
  ])("writes the YAML number %s as %s, read back as a number", (source, written) => {
    expect(converted(source, "yaml")).toBe(`${written}\n`);

    const nested = converted(`{"a":[{"b":${source}}]}`, "yaml");
    expect(nested).toContain(`b: ${written}\n`);
    const loaded = yamlLoad(nested) as { a: { b: unknown }[] };
    expect(typeof loaded.a[0]?.b).toBe("number");
    expect(Number(loaded.a[0]?.b)).toBe(Number(source) + 0);
  });

  it("keeps strings that look like numbers as strings in YAML", () => {
    expect(yamlLoad(converted('["1e3","1.0e+3","-0"]', "yaml"))).toEqual([
      "1e3",
      "1.0e+3",
      "-0",
    ]);
  });

  it.each(["1e400", "-1E400", "1".repeat(400)])(
    "refuses to write %s to YAML",
    (number) => {
      expect(convert(`{"a":[${number}]}`, "yaml")).toMatchObject({
        kind: "failed",
        message: expect.stringMatching(/too large for YAML/u) as string,
      });
    },
  );

  it.each(FORMATS)("refuses duplicate keys in %s and names the key", (format) => {
    for (const text of ['{"a":1,"\\u0061":2}', '[{"x":[{"a":1,"a":2}]}]']) {
      expect(convert(text, format)).toMatchObject({
        kind: "failed",
        message: expect.stringContaining('the key "a" more than once') as string,
      });
    }
  });

  it.each(FORMATS)("keeps a __proto__ key in %s", (format) => {
    expect(converted('{"__proto__":1}', format)).toContain("__proto__");
  });

  it("ends CSV records with LF", () => {
    expect(converted('[{"a":1},{"a":2}]', "csv")).toBe("a\n1\n2");
  });

  it.each(["yaml", "xml"] as const)(
    "explains deep nesting that %s cannot write",
    (format) => {
      expect(convert(generateDeepNestedJson(20_000).text, format)).toMatchObject({
        kind: "failed",
        message: expect.stringMatching(/nested too deeply/u) as string,
      });
    },
  );
});
