/** Step 20: keywords that the draft ignores must not decide the verdict. */
import { describe, expect, it } from "vitest";

import { validateJsonSchema } from "../../src/worker/schema";

const DRAFT_04 = "http://json-schema.org/draft-04/schema#";
const DRAFT_07 = "http://json-schema.org/draft-07/schema#";

const status = (instance: unknown, schema: unknown): string =>
  validateJsonSchema(JSON.stringify(instance), JSON.stringify(schema)).status;

describe("keywords next to $ref", () => {
  const schema = (extra: object) => ({
    definitions: { n: { type: "number" } },
    properties: { a: { $ref: "#/definitions/n", ...extra } },
  });

  it.each([{ maximum: 1 }, { type: "string" }, { enum: [1] }, { nullable: true }])(
    "are ignored under draft-07: %o",
    (extra) => {
      expect(status({ a: 5 }, { $schema: DRAFT_07, ...schema(extra) })).toBe("valid");
      expect(status({ a: "x" }, { $schema: DRAFT_07, ...schema(extra) })).toBe(
        "invalid",
      );
    },
  );

  it.each([{ maximum: 1 }, { type: "string" }])("apply under 2020-12: %o", (extra) => {
    expect(status({ a: 5 }, schema(extra))).toBe("invalid");
  });

  it("keeps the definitions beside a root $ref", () => {
    const root = {
      $schema: DRAFT_07,
      $ref: "#/definitions/n",
      type: "string",
      definitions: { n: { type: "number" } },
    };

    expect(status(5, root)).toBe("valid");
    expect(status("x", root)).toBe("invalid");
  });
});

describe("OpenAPI nullable", () => {
  it.each([DRAFT_07, undefined])("does not allow null (%s)", ($schema) => {
    expect(status(null, { $schema, type: "string", nullable: true })).toBe("invalid");
    expect(
      status(
        { a: [null] },
        { $schema, properties: { a: { items: { type: "string", nullable: true } } } },
      ),
    ).toBe("invalid");
  });

  it("is ignored without a type", () => {
    expect(status(null, { nullable: true })).toBe("valid");
  });

  it("stays a key of the data and of const and enum values", () => {
    const value = { nullable: true };

    expect(status(value, { const: value })).toBe("valid");
    expect(status(value, { enum: [value] })).toBe("valid");
    expect(status(value, { properties: { nullable: { type: "string" } } })).toBe(
      "invalid",
    );
    expect(status({}, { required: ["nullable"] })).toBe("invalid");
  });
});

describe("draft-04", () => {
  const check = (instance: unknown, schema: object): string =>
    status(instance, { $schema: DRAFT_04, ...schema });

  it.each([DRAFT_04, "https://json-schema.org/draft-04/schema"])(
    "accepts %s and names the draft",
    ($schema) => {
      const report = validateJsonSchema("1", JSON.stringify({ $schema }));

      expect(report).toMatchObject({ status: "valid", draft: "draft-04" });
    },
  );

  it("reads the boolean form of exclusiveMaximum", () => {
    const schema = { maximum: 5, exclusiveMaximum: true };

    expect(check(4, schema)).toBe("valid");
    expect(check(5, schema)).toBe("invalid");
  });

  it("refuses the numeric form of exclusiveMaximum", () => {
    expect(check(1, { exclusiveMaximum: 5 })).toBe("error");
  });

  it("follows a $ref to a schema named by id", () => {
    const schema = {
      id: "http://example.com/root.json",
      definitions: { n: { id: "item.json", type: "number" } },
      properties: { a: { $ref: "http://example.com/item.json" } },
    };

    expect(check({ a: 1 }, schema)).toBe("valid");
    expect(check({ a: "x" }, schema)).toBe("invalid");
  });

  it.each([{ maximum: 1 }, { type: "string" }, { nullable: true }])(
    "ignores keywords next to $ref: %o",
    (extra) => {
      const schema = {
        definitions: { n: { type: "number" } },
        properties: { a: { $ref: "#/definitions/n", ...extra } },
      };

      expect(check({ a: 5 }, schema)).toBe("valid");
    },
  );

  it.each([
    { const: 2 },
    { contains: { type: "string" } },
    { propertyNames: { maxLength: 0 } },
    { if: { type: "array" }, then: { maxItems: 0 }, else: false },
  ])("ignores a keyword from a later draft: %o", (schema) => {
    expect(check([1], schema)).toBe("valid");
    expect(check({ a: 1 }, schema)).toBe("valid");
  });

  it("keeps a property that has a later keyword as its name", () => {
    const schema = { properties: { const: { type: "string" } } };

    expect(check({ const: 1 }, schema)).toBe("invalid");
  });
});
