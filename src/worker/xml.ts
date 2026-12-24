/**
 * D2: writes the exact document tree as XML with one `<root>` element. The walk
 * is iterative and stops at the output limit, so nesting cannot exhaust memory.
 */

import { MAX_OUTPUT_BYTES, utf8Length } from "../engine/json/format";
import { scalarValue } from "../engine/json/inspect";
import type { JsonNode } from "../engine/json/reader";

export type XmlResult =
  | { readonly kind: "written"; readonly text: string }
  | { readonly kind: "forbidden-character"; readonly codePoint: number }
  | { readonly kind: "output-too-large" };

/** Outside the XML 1.0 `Char` production, also when written as a reference. */
const FORBIDDEN = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

/** XML 1.0 `Name` without `:`. */
const NAME_START =
  "A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D" +
  "\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF" +
  "\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
const NAME = new RegExp(
  `^[${NAME_START}][\\u0300-\\u036F${NAME_START}\\-.0-9\\u00B7\\u203F-\\u2040]*$`,
  "u",
);

/**
 * Parsers turn a raw CR into LF, and a raw tab or line break in an attribute
 * into a space, so those are written as references.
 */
const REFERENCES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "\t": "&#9;",
  "\n": "&#10;",
  "\r": "&#13;",
};
const escapeText = (text: string): string =>
  text.replace(/[&<>\r]/gu, (char) => REFERENCES[char] ?? char);
const escapeAttribute = (text: string): string =>
  text.replace(/[&<>"\t\n\r]/gu, (char) => REFERENCES[char] ?? char);

type Container = Extract<JsonNode, { kind: "object" | "array" }>;

interface Frame {
  readonly node: Container;
  readonly tag: string;
  next: number;
}

const scalarText = (node: Exclude<JsonNode, Container>): string =>
  node.kind === "number" ? node.source : String(scalarValue(node) ?? "");

export const writeXml = (
  root: JsonNode,
  maxBytes: number = MAX_OUTPUT_BYTES,
): XmlResult => {
  const stack: Frame[] = [];
  const parts: string[] = [];
  let bytes = 0;
  let next: { readonly key: string | null; readonly node: JsonNode } | null = {
    key: "root",
    node: root,
  };

  const forbidden = (text: string): XmlResult | null => {
    const found = FORBIDDEN.exec(text)?.[0].codePointAt(0);
    return found === undefined
      ? null
      : { kind: "forbidden-character", codePoint: found };
  };
  const line = (depth: number, content: string): boolean => {
    const text = `${"  ".repeat(depth)}${content}\n`;
    bytes += utf8Length(text);
    parts.push(text);
    return bytes <= maxBytes;
  };

  for (;;) {
    if (next !== null) {
      const { key, node }: { key: string | null; node: JsonNode } = next;
      next = null;

      // A null key is an array entry.
      let tag = "item";
      let attribute = "";
      if (key !== null) {
        const refused = forbidden(key);
        if (refused !== null) return refused;
        if (NAME.test(key)) tag = key;
        else attribute = ` name="${escapeAttribute(key)}"`;
      }

      const depth = stack.length;
      if (node.kind === "object" || node.kind === "array") {
        const size = node.kind === "object" ? node.members.length : node.items.length;
        const open = size === 0 ? `<${tag}${attribute}/>` : `<${tag}${attribute}>`;
        if (!line(depth, open)) return { kind: "output-too-large" };
        if (size > 0) stack.push({ node, tag, next: 0 });
      } else {
        const text = scalarText(node);
        const refused = forbidden(text);
        if (refused !== null) return refused;
        const element =
          text === ""
            ? `<${tag}${attribute}/>`
            : `<${tag}${attribute}>${escapeText(text)}</${tag}>`;
        if (!line(depth, element)) return { kind: "output-too-large" };
      }
    }

    const frame = stack[stack.length - 1];
    if (frame === undefined) {
      return { kind: "written", text: parts.join("") };
    }

    if (frame.node.kind === "object") {
      const member = frame.node.members[frame.next];
      if (member !== undefined) next = { key: member.key, node: member.value };
    } else {
      const item = frame.node.items[frame.next];
      if (item !== undefined) next = { key: null, node: item };
    }
    frame.next += 1;

    if (next === null) {
      stack.pop();
      if (!line(stack.length, `</${frame.tag}>`)) return { kind: "output-too-large" };
    }
  }
};
