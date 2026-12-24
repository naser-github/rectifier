/** Step 20: keywords that the draft ignores must not decide the verdict. */
import { describe, expect, it } from "vitest";

import { validateJsonSchema } from "../../src/worker/schema";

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
