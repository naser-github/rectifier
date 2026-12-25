import type { ErrorObject } from "ajv";
import type { Diagnostic } from "../domain/diagnostics";
import type { SchemaDraft, SchemaReport } from "../domain/workspace";
import { readJson, type JsonNode } from "../engine/json/reader";
import { createValidators, UnsupportedSchema } from "./schemaValidator";

/** More than this is not readable in the drawer. */
const MAX_LISTED = 100;
const MAX_SHOWN_NUMBER = 40;

const DRAFTS: ReadonlyMap<string, SchemaDraft> = new Map(
  ["http", "https"].flatMap((scheme): [string, SchemaDraft][] => [
    [`${scheme}://json-schema.org/draft-04/schema`, "draft-04"],
    [`${scheme}://json-schema.org/draft-07/schema`, "draft-07"],
    [`${scheme}://json-schema.org/draft/2020-12/schema`, "2020-12"],
  ]),
);

const toDiagnostic = (code: string, message: string): Diagnostic => ({
  code,
  message,
  position: { offset: 0, line: 1, column: 1 },
  reliability: "confirmed",
  repairState: "not-applicable",
  severity: "error",
});

const failed = (
  code: string,
  message: string,
  draft: SchemaDraft | null = null,
  warnings: readonly string[] = [],
): SchemaReport => ({
  status: "error",
  draft,
  diagnostics: [toDiagnostic(code, message)],
  warnings,
});

const limit = (lines: readonly string[], noun: string): readonly string[] =>
  lines.length <= MAX_LISTED
    ? lines
    : [
        ...lines.slice(0, MAX_LISTED),
        `${String(lines.length - MAX_LISTED)} more ${noun} not listed.`,
      ];

/** The decimal value of a JSON number, written one way only. */
const decimalValue = (source: string): string => {
  const [mantissa = "", exponent = "0"] = source.toLowerCase().split("e");
  const [whole = "", fraction = ""] = mantissa.replace("-", "").split(".");
  const digits = (whole + fraction).replace(/^0+/u, "");
  if (digits === "") return "0";

  const significant = digits.replace(/0+$/u, "");
  const power = Number(exponent) - fraction.length + digits.length - significant.length;
  return `${mantissa.startsWith("-") ? "-" : ""}${significant}e${String(power)}`;
};

const isExact = (source: string): boolean => {
  const value = Number(source);
  return Number.isFinite(value) && decimalValue(source) === decimalValue(String(value));
};

const shorten = (text: string): string =>
  text.length <= MAX_SHOWN_NUMBER ? text : `${text.slice(0, MAX_SHOWN_NUMBER)}…`;

/** Names what JSON.parse changes without telling: repeated keys and rounded numbers. */
const findInexact = (text: string, document: "input" | "schema"): readonly string[] => {
  const read = readJson(text);
  if (!read.ok) return [];

  const keys = new Set<string>();
  const numbers = new Set<string>();
  const pending: JsonNode[] = [read.root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.kind === "number") {
      if (!isExact(node.source)) numbers.add(node.source);
    } else if (node.kind === "array") {
      for (const item of [...node.items].reverse()) pending.push(item);
    } else if (node.kind === "object") {
      const seen = new Set<string>();
      for (const member of node.members) {
        if (seen.has(member.key)) keys.add(member.key);
        seen.add(member.key);
      }
      for (const member of [...node.members].reverse()) pending.push(member.value);
    }
  }

  const used = document === "input" ? "checked" : "used";
  return [
    ...[...keys].map(
      (key) =>
        `The ${document} has the key ${JSON.stringify(key)} more than once. Only the last value was ${used}.`,
    ),
    ...[...numbers].map(
      (source) =>
        `The ${document} has a number that cannot be held exactly: ${shorten(source)} (read as ${String(Number(source))}).`,
    ),
  ];
};

const describeError = ({ instancePath, message }: ErrorObject): string =>
  `${message ?? "Validation error"} at ${instancePath || "/"}`;

const describeFailure = (err: unknown): string => {
  if (err instanceof UnsupportedSchema) return err.message;
  // The stack is full: a reference led back to itself without reading further.
  if (err instanceof RangeError && err.message.includes("call stack")) {
    return "This schema refers to itself in a way that cannot be checked.";
  }
  const message = err instanceof Error ? err.message : "Unknown schema error";
  return `The schema could not be used: ${message}`;
};

/** Keywords whose value is data, so it is never read as a schema. */
const DATA_KEYWORDS = new Set(["const", "enum", "default", "examples"]);
/** Keywords whose value maps names to schemas: its keys are not keywords. */
const NAME_MAPS = new Set([
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
  "dependencies",
  "dependentRequired",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Keywords Ajv obeys under every draft, though draft-04 does not have them. */
const AFTER_DRAFT_04 = new Set([
  "const",
  "contains",
  "propertyNames",
  "if",
  "then",
  "else",
]);

const REMOVED_BESIDE_REF = new Set(["type", "id", "$id"]);

/**
 * Removes what Ajv obeys but the draft ignores, with no option to stop it:
 * OpenAPI `nullable`, under draft-04 the later keywords, and under draft-04 and
 * draft-07 a `type`, `id` or `$id` beside `$ref`. The other keywords beside
 * `$ref` are skipped by `ignoreKeywordsWithRef`.
 *
 * Refuses a "__proto__" name, which Ajv skips without telling.
 */
const withoutIgnored = (schema: unknown, draft: SchemaDraft): unknown => {
  if (Array.isArray(schema)) {
    return schema.map((item) => withoutIgnored(item, draft));
  }
  if (!isRecord(schema)) return schema;

  const besideRef = draft !== "2020-12" && typeof schema.$ref === "string";
  const isIgnored = (key: string): boolean =>
    key === "nullable" ||
    (besideRef && REMOVED_BESIDE_REF.has(key)) ||
    (draft === "draft-04" && AFTER_DRAFT_04.has(key));
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !isIgnored(key))
      .map(([key, value]) => {
        if (DATA_KEYWORDS.has(key)) return [key, value];
        if (NAME_MAPS.has(key) && isRecord(value)) {
          if (Object.hasOwn(value, "__proto__")) {
            throw new UnsupportedSchema('a "__proto__" key');
          }
          const entries = Object.entries(value).map(
            ([name, item]) => [name, withoutIgnored(item, draft)] as const,
          );
          return [key, Object.fromEntries(entries)];
        }
        return [key, withoutIgnored(value, draft)];
      }),
  );
};

/**
 * Validates a JSON instance against a draft-04, draft-07 or 2020-12 JSON Schema.
 *
 * "warning" means the instance passes, but JSON.parse changed something in one
 * of the two documents, so the verdict may be wrong.
 */
export function validateJsonSchema(
  instanceText: string,
  schemaText: string,
): SchemaReport {
  let schema: unknown;
  try {
    schema = JSON.parse(schemaText) as unknown;
  } catch {
    return failed("schema.invalid", "The schema is not valid JSON.");
  }

  let instance: unknown;
  try {
    instance = JSON.parse(instanceText) as unknown;
  } catch {
    return failed(
      "schema.invalid-instance",
      "The input JSON is not valid. Fix syntax errors before checking the schema.",
    );
  }

  if (
    typeof schema !== "boolean" &&
    (typeof schema !== "object" || schema === null || Array.isArray(schema))
  ) {
    return failed("schema.invalid", "A schema must be an object, true or false.");
  }

  let draft: SchemaDraft = "2020-12";
  let body: boolean | Record<string, unknown> = schema as boolean;
  if (typeof schema === "object") {
    // The meta-schema is chosen here, so every accepted spelling of $schema works.
    const { $schema, ...rest } = schema as Record<string, unknown>;
    body = rest;
    if ($schema !== undefined) {
      const named =
        typeof $schema === "string"
          ? DRAFTS.get($schema.replace(/#$/u, ""))
          : undefined;
      if (named === undefined) {
        return failed(
          "schema.unsupported-draft",
          `This schema draft is not supported: ${JSON.stringify($schema)}. Use draft-04, draft-07 or 2020-12.`,
        );
      }
      draft = named;
    }
  }

  const warnings = limit(
    [...findInexact(instanceText, "input"), ...findInexact(schemaText, "schema")],
    "warnings",
  );

  try {
    // New instances for each check, so an $id is never taken. The meta-schema
    // is checked by its own, because the other refuses its $dynamicRef.
    const { checker, compiler } = createValidators(draft);
    if (checker.validateSchema(body) !== true) {
      const [first] = checker.errors ?? [];
      return failed(
        "schema.invalid",
        `The schema is not a valid ${draft} schema${first ? `: ${describeError(first)}` : "."}`,
        draft,
        warnings,
      );
    }

    const validate = compiler.compile(withoutIgnored(body, draft) as typeof body);
    // An async validator returns a promise, which would read as "valid".
    if ("$async" in validate) {
      return failed(
        "schema.invalid",
        '"$async" schemas are not supported.',
        draft,
        warnings,
      );
    }

    if (validate(instance)) {
      return {
        status: warnings.length === 0 ? "valid" : "warning",
        draft,
        diagnostics: [],
        warnings,
      };
    }

    const errors = validate.errors ?? [];
    const diagnostics = errors
      .slice(0, MAX_LISTED)
      .map((error) => toDiagnostic(`schema.${error.keyword}`, describeError(error)));
    if (errors.length > MAX_LISTED) {
      diagnostics.push(
        toDiagnostic(
          "schema.more",
          `${String(errors.length - MAX_LISTED)} more errors not listed.`,
        ),
      );
    }
    return { status: "invalid", draft, diagnostics, warnings };
  } catch (err) {
    return failed("schema.error", describeFailure(err), draft, warnings);
  }
}
