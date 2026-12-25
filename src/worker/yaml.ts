/**
 * Writes the exact document tree as YAML with js-yaml. Strings that js-yaml
 * would write so that they read back differently are quoted here instead.
 */
import { DEFAULT_SCHEMA, Type, dump } from "js-yaml";

import { MAX_OUTPUT_BYTES, utf8Length } from "../engine/json/format";
import { scalarValue } from "../engine/json/inspect";
import type { JsonNode } from "../engine/json/reader";

// Longer than any real number. js-yaml's pattern for "1:30" overflows the stack
// on megabytes of such a string.
const MAX_PLAIN_NUMERIC_LENGTH = 10_000;

/** What a YAML 1.1 reader takes as a number, underscores included. */
const YAML_1_1_NUMBER =
  /^[-+]?(?:0b[01_]+|0o[0-7_]+|0x[\da-fA-F_]+|\d[\d_]*(?:\.[\d._]*)?(?:[eE][-+]?\d+)?|\.[\d_][\d._]*(?:[eE][-+]?\d+)?)$/u;

const needsSingleQuotes = (text: string): boolean =>
  text.includes("_") && YAML_1_1_NUMBER.test(text);

const needsDoubleQuotes = (text: string): boolean =>
  // The document end marker.
  /^\.\.\.(?:\s|$)/u.test(text) ||
  // A block scalar cannot tell leading blanks from its own indentation.
  (/^\s/u.test(text) && text.includes("\n")) ||
  // Folding does not know that a tab starts a more indented line.
  (text.includes("\t") && (text.includes("\n") || text.length > 40)) ||
  (text.length > MAX_PLAIN_NUMERIC_LENGTH && /^[-+]?\d/u.test(text));

// JSON.stringify leaves these raw, and YAML does not allow them so.
const YAML_UNPRINTABLE = /[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/gu;

const doubleQuoted = (text: string): string =>
  JSON.stringify(text).replace(
    YAML_UNPRINTABLE,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** A number that js-yaml writes as this exact text. */
class YamlNumber {
  constructor(readonly text: string) {}
}

// js-yaml writes the text of these types as it is. `resolve` is never used for
// reading and never claims a string.
const YAML_SCHEMA = DEFAULT_SCHEMA.extend({
  implicit: [
    new Type("tag:rectifier,2026:number", {
      kind: "scalar",
      instanceOf: YamlNumber,
      resolve: () => false,
      represent: (value) => (value as YamlNumber).text,
    }),
    new Type("tag:rectifier,2026:quoted", {
      kind: "scalar",
      // Keys pass through here too.
      predicate: (value) => {
        const text: unknown = value;
        return (
          typeof text === "string" &&
          (needsDoubleQuotes(text) || needsSingleQuotes(text))
        );
      },
      resolve: () => false,
      represent: (value) => {
        const text = value as unknown as string;
        return needsDoubleQuotes(text) ? doubleQuoted(text) : `'${text}'`;
      },
    }),
  ],
});

/**
 * An object that lists its keys in document order. Plain objects move
 * number-like keys such as "10" to the front.
 */
const orderedObject = (entries: [string, unknown][]): object => {
  const keys = entries.map(([key]) => key);
  return new Proxy(Object.fromEntries(entries), { ownKeys: () => keys });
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

// Such a string is written on one line, with escapes.
const ESCAPED_ONLY =
  /[^\t\n\u0020-\u007e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/u;

/**
 * The indentation that a multi-line or long string takes in a block scalar. It
 * follows js-yaml: every line is indented, and long lines break at a space.
 */
const blockIndentBytes = (text: string, indent: number): number => {
  const width = Math.max(40, 80 - indent);
  if (text.length <= width && !text.includes("\n")) return 0;
  if (ESCAPED_ONLY.test(text) || needsDoubleQuotes(text)) return 0;

  let lines = 0;
  for (const paragraph of text.split("\n")) {
    if (paragraph === "") continue;
    lines += 1;
    if (paragraph.startsWith(" ")) continue;
    let start = 0;
    while (paragraph.length - start > width) {
      let space = paragraph.lastIndexOf(" ", start + width);
      if (space <= start) space = paragraph.indexOf(" ", start + width);
      if (space < 0) break;
      lines += 1;
      start = space + 1;
    }
  }
  return lines * indent;
};

const isFilled = (node: JsonNode): boolean =>
  (node.kind === "object" && node.members.length > 0) ||
  (node.kind === "array" && node.items.length > 0);

/**
 * Whether the output would pass `maxBytes`, without building it. It counts
 * what is surely written: indentation, keys, values and line breaks.
 */
const isTooLarge = (root: JsonNode, maxBytes: number): boolean => {
  let bytes = 0;
  const pending: { readonly node: JsonNode; readonly depth: number }[] = [
    { node: root, depth: 0 },
  ];
  const addScalar = (node: JsonNode, depth: number): void => {
    if (node.kind === "string") {
      const text = String(scalarValue(node));
      bytes += utf8Length(text) + blockIndentBytes(text, 2 * Math.max(1, depth));
    } else if (node.kind === "number" || node.kind === "literal") {
      bytes += node.source.length;
    } else {
      bytes += 2;
    }
  };

  if (!isFilled(root)) addScalar(root, 0);

  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const { node, depth } = entry;

    if (node.kind === "object") {
      for (const { key, value } of node.members) {
        // Indentation, the key, ":" and the line break.
        bytes += 2 * depth + utf8Length(key) + 2;
        if (isFilled(value)) {
          pending.push({ node: value, depth: depth + 1 });
        } else {
          addScalar(value, depth + 1);
        }
        if (bytes > maxBytes) return true;
      }
    } else if (node.kind === "array") {
      for (const item of node.items) {
        // A filled item starts on the line of its first child.
        if (isFilled(item)) {
          pending.push({ node: item, depth: depth + 1 });
          continue;
        }
        // Indentation, "- " and the line break.
        bytes += 2 * depth + 3;
        addScalar(item, depth + 1);
        if (bytes > maxBytes) return true;
      }
    }
  }

  return bytes > maxBytes;
};

/** Returns null when the output would pass `maxBytes`. */
export const writeYaml = (
  root: JsonNode,
  maxBytes: number = MAX_OUTPUT_BYTES,
): string | null => {
  if (isTooLarge(root, maxBytes)) return null;

  const text = dump(toYamlValue(root), {
    indent: 2,
    noRefs: true,
    schema: YAML_SCHEMA,
  });

  return utf8Length(text) > maxBytes ? null : text;
};
