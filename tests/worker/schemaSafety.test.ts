/** Where the validator library is wrong, Schema Check must be exact or say it cannot check. */
import { describe, expect, it } from "vitest";

import { validateJsonSchema } from "../../src/worker/schema";

const DRAFT_04 = "http://json-schema.org/draft-04/schema#";
const DRAFT_07 = "http://json-schema.org/draft-07/schema#";
const DRAFT_2020 = "https://json-schema.org/draft/2020-12/schema";

const check = (instance: string, schema: unknown) =>
  validateJsonSchema(
    instance,
    typeof schema === "string" ? schema : JSON.stringify(schema),
  );
const status = (instance: unknown, schema: unknown): string =>
  check(JSON.stringify(instance), schema).status;
const refused = (instance: string, schema: unknown, what: string): void => {
  const report = check(instance, schema);

  expect(report.status).toBe("error");
  expect(report.diagnostics[0]?.message).toBe(
    `The schema could not be checked: ${what} is not supported.`,
  );
};

const LIST = {
  $id: "list",
  type: "array",
  items: { $dynamicRef: "#itemType" },
  $defs: { any: { $dynamicAnchor: "itemType" } },
};
const GENERIC_LIST = {
  $schema: DRAFT_2020,
  $id: "https://ex.com/root",
  $ref: "list",
  $defs: { str: { $dynamicAnchor: "itemType", type: "string" }, list: LIST },
};

describe("$dynamicRef", () => {
  it.each(['["a"]', "[1]", "[[]]"])("is refused: %s", (instance) => {
    refused(instance, GENERIC_LIST, "$dynamicRef");
  });

  it("is refused when it comes from the 2020-12 meta-schema", () => {
    refused("{}", { $dynamicAnchor: "meta", $ref: DRAFT_2020 }, "$dynamicRef");
  });

  it("does not refuse $dynamicAnchor alone, which then only names a schema", () => {
    const schema = {
      $ref: "#a",
      $defs: { d: { $dynamicAnchor: "a", type: "integer" } },
    };

    expect(status(1, schema)).toBe("valid");
    expect(status("x", schema)).toBe("invalid");
    expect(status(1, { $dynamicAnchor: "a", type: "integer" })).toBe("valid");
  });

  it("is ignored as $recursiveRef, which 2020-12 does not have", () => {
    const schema = { properties: { a: { $recursiveRef: "#" } }, type: "object" };

    expect(status({ a: 1 }, schema)).toBe("valid");
  });

  it("is not read from a property name or from data", () => {
    const value = { $dynamicRef: "#a" };

    expect(status(value, { properties: { $dynamicRef: { type: "string" } } })).toBe(
      "valid",
    );
    expect(status(value, { const: value })).toBe("valid");
    expect(status(value, { enum: [value], default: value, examples: [value] })).toBe(
      "valid",
    );
  });
});

describe("contains with unevaluatedItems", () => {
  const what = "contains together with unevaluatedItems";

  it.each([
    { contains: { type: "string" }, unevaluatedItems: false },
    { allOf: [{ contains: { type: "string" } }], unevaluatedItems: { type: "string" } },
  ])("is refused: %o", (schema) => {
    refused('["a",1]', schema, what);
  });

  it("is allowed one at a time, and draft-07 has no unevaluatedItems", () => {
    expect(status(["a"], { contains: { type: "string" } })).toBe("valid");
    expect(status([1], { unevaluatedItems: false })).toBe("invalid");
    expect(
      status(["a"], { $schema: DRAFT_07, contains: {}, unevaluatedItems: false }),
    ).toBe("valid");
  });

  it("is not read from a property name or from data", () => {
    const schema = {
      properties: { contains: {}, unevaluatedItems: {} },
      default: { contains: {}, unevaluatedItems: false },
    };

    expect(status({ contains: 1 }, schema)).toBe("valid");
  });
});

describe("a __proto__ key in the schema", () => {
  const instance = '{"__proto__":1}';

  it.each([
    "properties",
    "patternProperties",
    "dependencies",
    "dependentSchemas",
    "dependentRequired",
    "$defs",
    "definitions",
  ])("is refused in %s", (keyword) => {
    const value = keyword === "dependentRequired" ? '["a"]' : '{"type":"string"}';
    const map = `"${keyword}":{"__proto__":${value}}`;

    refused(instance, `{${map}}`, 'a "__proto__" key');
    refused(instance, `{"allOf":[{${map}}]}`, 'a "__proto__" key');
    refused(instance, `{"$schema":"${DRAFT_07}",${map}}`, 'a "__proto__" key');
  });

  it("is allowed as data and in required", () => {
    expect(check(instance, '{"required":["__proto__"]}').status).toBe("valid");
    expect(check(instance, '{"const":{"__proto__":1}}').status).toBe("valid");
    expect(check(instance, '{"default":{"properties":{"__proto__":1}}}').status).toBe(
      "valid",
    );
  });
});

describe("multipleOf", () => {
  it.each([
    [19.99, 0.01],
    [0.3, 0.1],
    [-4.5, 1.5],
    [0, 0.7],
    [1e308, 1e-308],
    [1e-7, 1e-8],
  ])("%d is a multiple of %d", (value, multipleOf) => {
    for (const $schema of [DRAFT_04, DRAFT_07, DRAFT_2020]) {
      expect(status(value, { $schema, multipleOf })).toBe("valid");
    }
  });

  it.each([
    [1.0000000001, 1],
    [19.991, 0.01],
    [1, 0.3],
    [1e-8, 1e-7],
  ])("%d is not a multiple of %d", (value, multipleOf) => {
    for (const $schema of [DRAFT_04, DRAFT_07, DRAFT_2020]) {
      const report = check(JSON.stringify(value), { $schema, multipleOf });

      expect(report.status).toBe("invalid");
      expect(report.diagnostics[0]?.message).toBe(
        `must be multiple of ${String(multipleOf)} at /`,
      );
    }
  });

  it("gives no verdict on a number too large to hold", () => {
    expect(check("1e400", { multipleOf: 2 }).status).toBe("error");
  });
});

describe("if without then or else", () => {
  const schema = {
    if: { properties: { a: { const: 1 } }, required: ["a"] },
    unevaluatedProperties: false,
  };

  it("marks the properties it evaluated when it passes", () => {
    expect(status({ a: 1 }, schema)).toBe("valid");
    expect(status({ a: 1, b: 1 }, schema)).toBe("invalid");
  });

  it("marks nothing when it fails", () => {
    expect(status({ a: 2 }, schema)).toBe("invalid");
    expect(status({ a: 2 }, { ...schema, else: true })).toBe("invalid");
  });

  it("keeps the properties evaluated beside a failing if", () => {
    const both = { properties: { b: true }, ...schema };

    expect(status({ b: 1 }, both)).toBe("valid");
    expect(status({ a: 2, b: 1 }, both)).toBe("invalid");
  });

  it("marks items, and marks none when it fails", () => {
    const items = { if: { prefixItems: [{ const: 1 }] }, unevaluatedItems: false };

    expect(status([1], items)).toBe("valid");
    expect(status([2], items)).toBe("invalid");
  });

  it("still applies then and else", () => {
    const full = {
      if: { type: "string" },
      then: { maxLength: 1 },
      else: { type: "number" },
    };

    expect(status("a", full)).toBe("valid");
    expect(status("ab", full)).toBe("invalid");
    expect(status(1, full)).toBe("valid");
    expect(status(null, full)).toBe("invalid");
  });
});

describe("dependencies", () => {
  const dependencies = { a: ["b"] };

  it("is ignored under 2020-12", () => {
    expect(status({ a: 1 }, { dependencies })).toBe("valid");
  });

  it.each([DRAFT_04, DRAFT_07])("applies under %s", ($schema) => {
    expect(status({ a: 1 }, { $schema, dependencies })).toBe("invalid");
  });
});

describe("self reference", () => {
  it("is explained plainly when it never ends", () => {
    const report = check("1", {
      $defs: { a: { $ref: "#/$defs/a" } },
      $ref: "#/$defs/a",
    });

    expect(report.status).toBe("error");
    expect(report.diagnostics[0]?.message).toBe(
      "This schema refers to itself in a way that cannot be checked.",
    );
  });
});

describe("an id beside $ref", () => {
  it.each([
    [DRAFT_04, "id"],
    [DRAFT_07, "$id"],
  ])("is ignored under %s", ($schema, keyword) => {
    const schema = {
      $schema,
      [keyword]: "http://o/x",
      $ref: "#/definitions/a",
      definitions: { a: { type: "integer" } },
    };

    expect(status(1, schema)).toBe("valid");
    expect(status("x", schema)).toBe("invalid");
    expect(
      status(1, {
        $schema,
        properties: {},
        allOf: [{ [keyword]: "http://o/y", $ref: "#/definitions/a" }],
        definitions: schema.definitions,
      }),
    ).toBe("valid");
  });
});

describe("what was evaluated is what passed", () => {
  const text = { prefixItems: [{ type: "string" }] };

  it.each([
    { anyOf: [text, true], unevaluatedItems: false },
    { anyOf: [text, { type: "array" }], unevaluatedItems: false },
    { oneOf: [text, { minItems: 1 }], unevaluatedItems: false },
    {
      $ref: "#/$defs/a",
      $defs: { a: { anyOf: [text, true] } },
      unevaluatedItems: false,
    },
  ])("does not count a failed branch: %o", (schema) => {
    expect(status([1], schema)).toBe("invalid");
    expect(status([], schema)).toBe("valid");
  });

  it("keeps what was evaluated before a failed branch", () => {
    const items = {
      prefixItems: [true],
      anyOf: [{ prefixItems: [true, { type: "string" }] }, true],
      unevaluatedItems: false,
    };
    const properties = {
      properties: { a: true },
      anyOf: [{ properties: { b: true }, required: ["b"] }, true],
      unevaluatedProperties: false,
    };

    expect(status([1], items)).toBe("valid");
    expect(status([1, 2], items)).toBe("invalid");
    expect(status({ a: 1 }, properties)).toBe("valid");
    expect(status({ a: 1, c: 1 }, properties)).toBe("invalid");
  });

  it.each(["constructor", "toString", "__proto__"])(
    "does not count %s as evaluated because objects have it",
    (key) => {
      const schema = {
        anyOf: [{ patternProperties: { "^x": true } }],
        unevaluatedProperties: false,
      };

      expect(check(`{"${key}":1}`, schema).status).toBe("invalid");
    },
  );
});
