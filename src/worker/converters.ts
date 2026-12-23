import { DEFAULT_SCHEMA, Type, dump as yamlDump } from "js-yaml";
import { XMLBuilder } from "fast-xml-parser";
import Papa from "papaparse";
import type { ResultDocument } from "../domain/result";
import type { FormatOperation } from "../domain/workerProtocol";
import {
  formatJsonText,
  writeJson,
  type FormatTextResult,
} from "../engine/json/format";
import { inspectJson, scalarValue } from "../engine/json/inspect";
import { readJson, type JsonNode } from "../engine/json/reader";

// ---------------------------------------------------------------------------
// Format (beautify / minify)
// ---------------------------------------------------------------------------

export type FormatResult =
  | { readonly kind: "formatted"; readonly document: ResultDocument }
  | Exclude<FormatTextResult, { kind: "formatted" }>;

export function formatJson(
  text: string,
  operation: FormatOperation,
  revision: number,
): FormatResult {
  const formatted = formatJsonText(text, operation);

  if (formatted.kind !== "formatted") {
    return formatted;
  }

  return {
    kind: "formatted",
    document: { action: operation, format: "json", revision, text: formatted.text },
  };
}

// ---------------------------------------------------------------------------
// Shared conversion steps
// ---------------------------------------------------------------------------

export type ConvertResult =
  | { readonly kind: "converted"; readonly document: ResultDocument }
  | { readonly kind: "refused"; readonly message: string };

/** Builds the value one output library needs from the exact document tree. */
interface ValueShape {
  readonly number: (source: string) => unknown;
  readonly array: (node: JsonNode, items: () => unknown[]) => unknown;
}

/**
 * An object that lists its keys in document order. Plain objects move
 * number-like keys such as "10" to the front.
 */
const orderedObject = (entries: [string, unknown][]): object => {
  const keys = entries.map(([key]) => key);
  return new Proxy(Object.fromEntries(entries), { ownKeys: () => keys });
};

const toValue = (node: JsonNode, shape: ValueShape): unknown => {
  switch (node.kind) {
    case "object":
      return orderedObject(
        node.members.map((member) => [member.key, toValue(member.value, shape)]),
      );
    case "array":
      return shape.array(node, () => node.items.map((item) => toValue(item, shape)));
    case "number":
      return shape.number(node.source);
    default:
      return scalarValue(node);
  }
};

const refused = (message: string): ConvertResult => ({ kind: "refused", message });

/**
 * Reads the exact source, refuses what no output can hold, and turns a stack
 * overflow in a recursive output library into an explanation.
 */
const convert = (
  text: string,
  revision: number,
  format: "yaml" | "xml" | "csv",
  write: (root: JsonNode) => string | ConvertResult,
): ConvertResult => {
  const name = format.toUpperCase();
  const read = readJson(text);

  if (!read.ok) {
    return refused(`Cannot convert invalid JSON to ${format}.`);
  }

  const { duplicateKey, oversizeNumber } = inspectJson(read.root);

  if (duplicateKey !== null) {
    return refused(
      `Cannot convert to ${name}: an object has the key ${JSON.stringify(duplicateKey)} more than once.`,
    );
  }

  if (format === "yaml" && oversizeNumber !== null) {
    return refused(
      `Cannot convert to YAML: the number ${oversizeNumber.slice(0, 40)} is too large for YAML readers.`,
    );
  }

  try {
    const written = write(read.root);
    return typeof written === "string"
      ? {
          kind: "converted",
          document: { action: `convert-${format}`, format, revision, text: written },
        }
      : written;
  } catch (error) {
    if (error instanceof RangeError) {
      return refused(
        `Cannot convert to ${name}: the input is nested too deeply or is too large.`,
      );
    }
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Convert to YAML
// ---------------------------------------------------------------------------

/** A number that js-yaml writes as this exact text. */
class YamlNumber {
  constructor(readonly text: string) {}
}

const YAML_SCHEMA = DEFAULT_SCHEMA.extend({
  implicit: [
    new Type("tag:rectifier,2026:number", {
      kind: "scalar",
      instanceOf: YamlNumber,
      // Never used for reading, and never claims a string.
      resolve: () => false,
      represent: (value) => (value as YamlNumber).text,
    }),
  ],
});

/**
 * D9: keep the spelling when YAML 1.1 and 1.2 readers both see a number. YAML
 * 1.1 needs a dot and a signed exponent, so `1e3` becomes `1.0e+3`.
 */
const yamlSpelling = (source: string): string =>
  source.replace(
    /^(-?\d+)(\.\d+)?([eE])([+-]?)/u,
    (_match, whole: string, fraction: string | undefined, e: string, sign: string) =>
      `${whole}${fraction ?? ".0"}${e}${sign === "" ? "+" : sign}`,
  );

export function convertToYaml(text: string, revision: number): ConvertResult {
  return convert(text, revision, "yaml", (root) => {
    const value = toValue(root, {
      number: (source) => new YamlNumber(yamlSpelling(source)),
      array: (_node, items) => items(),
    });

    return yamlDump(value, { indent: 2, noRefs: true, schema: YAML_SCHEMA });
  });
}

// ---------------------------------------------------------------------------
// Convert to XML
// ---------------------------------------------------------------------------

export function convertToXml(text: string, revision: number): ConvertResult {
  return convert(text, revision, "xml", (root) => {
    const value = toValue(root, {
      number: (source) => source,
      array: (_node, items) => items(),
    });
    const wrapped = root.kind === "object" ? (value as object) : { root: value };

    // eslint-disable-next-line @typescript-eslint/no-deprecated
    const builder = new XMLBuilder({
      format: true,
      indentBy: "  ",
      suppressEmptyNode: true,
      ignoreAttributes: true,
    });

    return builder.build(wrapped);
  });
}

// ---------------------------------------------------------------------------
// Escape helpers for CSV flattening
// ---------------------------------------------------------------------------

const DOT_ESCAPE = "\\.";
const BACKSLASH_ESCAPE = "\\\\";

function escapePathKey(key: string): string {
  return key.replaceAll("\\", BACKSLASH_ESCAPE).replaceAll(".", DOT_ESCAPE);
}

// ---------------------------------------------------------------------------
// Flatten nested JSON for CSV
// ---------------------------------------------------------------------------

type FlatRow = Record<string, string>;

/** A nested array, already written as the compact JSON of its cell. */
class CompactJson {
  constructor(readonly text: string) {}
}

interface FlatTable {
  readonly columns: readonly string[];
  readonly rows: readonly ReadonlyMap<string, string>[];
}

function flattenTable(data: unknown): FlatTable | null {
  if (typeof data !== "object" || data === null) {
    return null;
  }

  const items: Record<string, unknown>[] = [];

  if (Array.isArray(data)) {
    if (data.length === 0) return null;

    for (const item of data) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return null;
      }
      items.push(item as Record<string, unknown>);
    }
  } else {
    items.push(data as Record<string, unknown>);
  }

  const columnOrder: string[] = [];
  const columnSet = new Set<string>();
  const rows: Map<string, string>[] = [];

  for (const item of items) {
    const row = new Map<string, string>();
    const stack: { value: unknown; prefix: string }[] = [{ value: item, prefix: "" }];

    while (stack.length > 0) {
      const entry = stack.pop() as { value: unknown; prefix: string };
      const { value, prefix } = entry;

      if (typeof value !== "object" || value === null) {
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        const cell = value === null ? "null" : String(value);
        if (!columnSet.has(prefix)) {
          columnSet.add(prefix);
          columnOrder.push(prefix);
        }
        row.set(prefix, cell);
        continue;
      }

      if (Array.isArray(value) || value instanceof CompactJson) {
        const cell = value instanceof CompactJson ? value.text : JSON.stringify(value);
        if (!columnSet.has(prefix)) {
          columnSet.add(prefix);
          columnOrder.push(prefix);
        }
        row.set(prefix, cell);
        continue;
      }

      const entries = Object.entries(value as Record<string, unknown>);
      // Push in reverse so the first entry is processed first (stack = LIFO)
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i];
        if (!entry) continue;
        const [key, val] = entry;
        const escapedKey = escapePathKey(key);
        const path = prefix ? `${prefix}.${escapedKey}` : escapedKey;
        stack.push({ value: val, prefix: path });
      }
    }

    rows.push(row);
  }

  return { columns: columnOrder, rows };
}

const toCells = (table: FlatTable): string[][] =>
  table.rows.map((row) => table.columns.map((column) => row.get(column) ?? ""));

export function flattenForCsv(data: unknown): FlatRow[] | null {
  const table = flattenTable(data);

  return table === null
    ? null
    : toCells(table).map((cells) =>
        Object.fromEntries(
          table.columns.map((column, index) => [column, cells[index] ?? ""]),
        ),
      );
}

export function convertToCsv(text: string, revision: number): ConvertResult {
  return convert(text, revision, "csv", (root) => {
    // Only the top-level array becomes rows; a nested array stays in its cell.
    const value = toValue(root, {
      number: (source) => source,
      array: (node, items) =>
        node === root ? items() : new CompactJson(writeJson(node, "minify") ?? ""),
    });
    const table = flattenTable(value);

    return table === null
      ? refused("CSV requires an object or a non-empty array of objects.")
      : Papa.unparse(
          { fields: [...table.columns], data: toCells(table) },
          { newline: "\n" },
        );
  });
}
