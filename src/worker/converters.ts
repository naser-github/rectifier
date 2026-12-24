import { DEFAULT_SCHEMA, Type, dump as yamlDump } from "js-yaml";
import Papa from "papaparse";
import type { ResultDocument } from "../domain/result";
import type { FormatOperation } from "../domain/workerProtocol";
import {
  formatJsonText,
  MAX_OUTPUT_BYTES,
  utf8Length,
  writeJson,
  type FormatTextResult,
} from "../engine/json/format";
import { inspectJson, scalarValue } from "../engine/json/inspect";
import { readJson, type JsonNode } from "../engine/json/reader";
import { writeXml } from "./xml";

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

/**
 * An object that lists its keys in document order. Plain objects move
 * number-like keys such as "10" to the front.
 */
const orderedObject = (entries: [string, unknown][]): object => {
  const keys = entries.map(([key]) => key);
  return new Proxy(Object.fromEntries(entries), { ownKeys: () => keys });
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

/** Builds the value js-yaml needs from the exact document tree. */
const toYamlValue = (node: JsonNode): unknown => {
  switch (node.kind) {
    case "object":
      return orderedObject(
        node.members.map((member) => [member.key, toYamlValue(member.value)]),
      );
    case "array":
      return node.items.map(toYamlValue);
    case "number":
      return new YamlNumber(yamlSpelling(node.source));
    default:
      return scalarValue(node);
  }
};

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
    return yamlDump(toYamlValue(root), {
      indent: 2,
      noRefs: true,
      schema: YAML_SCHEMA,
    });
  });
}

// ---------------------------------------------------------------------------
// Convert to XML
// ---------------------------------------------------------------------------

export function convertToXml(text: string, revision: number): ConvertResult {
  return convert(text, revision, "xml", (root) => {
    const written = writeXml(root);

    switch (written.kind) {
      case "written":
        return written.text;
      case "forbidden-character": {
        const code = written.codePoint.toString(16).toUpperCase().padStart(4, "0");
        return refused(
          `Cannot convert to XML: XML cannot hold the character U+${code}.`,
        );
      }
      case "output-too-large":
        return refused(
          "Cannot convert to XML: the output would pass 50 MB, because the input is nested too deeply or is too large.",
        );
    }
  });
}

// ---------------------------------------------------------------------------
// Flatten nested JSON for CSV
// ---------------------------------------------------------------------------

/** Dots and backslashes in a key are escaped, so a path names one column. */
const escapePathKey = (key: string): string =>
  key.replaceAll("\\", "\\\\").replaceAll(".", "\\.");

type FlatRow = Record<string, string>;

interface FlatTable {
  readonly columns: readonly string[];
  readonly rows: readonly ReadonlyMap<string, string>[];
}

type FlattenResult =
  | { readonly kind: "table"; readonly table: FlatTable }
  | { readonly kind: "refused"; readonly message: string };

const SHAPE_MESSAGE = "CSV requires an object or a non-empty array of objects.";

/** The text of a value that stays in one cell, or null for one that does not. */
const cellText = (node: JsonNode): string | null => {
  switch (node.kind) {
    case "object":
      return node.members.length === 0 ? "{}" : null;
    case "array": {
      // A nested array stays in its cell, as compact JSON.
      const json = writeJson(node, "minify");
      if (json === null) throw new RangeError("cell too large");
      return json;
    }
    case "string":
      return String(scalarValue(node));
    default:
      return node.source;
  }
};

/** Only the top level becomes rows. */
function flattenTable(root: JsonNode): FlattenResult {
  const items = root.kind === "array" ? root.items : [root];
  const columns = new Set<string>();
  const rows: Map<string, string>[] = [];

  if (items.length === 0) return { kind: "refused", message: SHAPE_MESSAGE };

  for (const item of items) {
    if (item.kind !== "object") return { kind: "refused", message: SHAPE_MESSAGE };

    const row = new Map<string, string>();
    // A path of null is the row itself; "" is the column of an empty key.
    const pending: { node: JsonNode; path: string | null }[] = [
      { node: item, path: null },
    ];

    for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
      const { node, path } = entry;
      const cell = path === null ? null : cellText(node);

      if (path !== null && cell !== null) {
        if (row.has(path)) {
          return {
            kind: "refused",
            message: `Cannot convert to CSV: two values need the column ${JSON.stringify(path)}.`,
          };
        }
        columns.add(path);
        row.set(path, cell);
      } else if (node.kind === "object") {
        // Push in reverse so the first member is processed first.
        for (let index = node.members.length - 1; index >= 0; index -= 1) {
          const member = node.members[index];
          if (!member) continue;
          const key = escapePathKey(member.key);
          pending.push({
            node: member.value,
            path: path === null ? key : `${path}.${key}`,
          });
        }
      }
    }

    rows.push(row);
  }

  return columns.size === 0
    ? {
        kind: "refused",
        message:
          "Cannot convert to CSV: the objects have no keys, so there are no columns.",
      }
    : { kind: "table", table: { columns: [...columns], rows } };
}

const toCells = (table: FlatTable): string[][] =>
  table.rows.map((row) => table.columns.map((column) => row.get(column) ?? ""));

export function flattenForCsv(data: unknown): FlatRow[] | null {
  const read = readJson(JSON.stringify(data));
  const flat = read.ok ? flattenTable(read.root) : null;

  return flat?.kind !== "table"
    ? null
    : toCells(flat.table).map((cells) =>
        Object.fromEntries(
          flat.table.columns.map((column, index) => [column, cells[index] ?? ""]),
        ),
      );
}

/**
 * The table has a cell for every column in every row, so it can be far larger
 * than the input. It is written row by row and stops at the limit.
 */
const writeCsv = (table: FlatTable, maxBytes: number): string | null => {
  const { columns } = table;
  const options = {
    newline: "\n",
    // A lone empty field would be a blank line, which readers drop.
    quotes: columns.length === 1 && ((value: unknown) => value === ""),
  };
  const lines: string[] = [];
  let bytes = -1; // The first line has no line feed before it.
  const add = (cells: readonly string[]): boolean => {
    const line = Papa.unparse([cells], options);
    bytes += utf8Length(line) + 1;
    lines.push(line);
    return bytes <= maxBytes;
  };

  if (!add(columns)) return null;
  for (const row of table.rows) {
    if (!add(columns.map((column) => row.get(column) ?? ""))) return null;
  }
  return lines.join("\n");
};

export function convertToCsv(
  text: string,
  revision: number,
  maxBytes: number = MAX_OUTPUT_BYTES,
): ConvertResult {
  return convert(text, revision, "csv", (root) => {
    const flat = flattenTable(root);

    if (flat.kind === "refused") return refused(flat.message);

    return (
      writeCsv(flat.table, maxBytes) ??
      refused(
        "Cannot convert to CSV: the output would pass 50 MB, because the input has too many columns or is too large.",
      )
    );
  });
}
