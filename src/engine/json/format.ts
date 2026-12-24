/**
 * Beautify and Minify. Only whitespace outside strings changes: every token is
 * written from its source text, never from a parsed value.
 */

import { readJson, type JsonNode } from "./reader";

/** D9: Beautify refuses when the output would pass this many UTF-8 bytes. */
export const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;

export type FormatStyle = "beautify" | "minify";

export type FormatTextResult =
  | { readonly kind: "formatted"; readonly text: string }
  | { readonly kind: "output-too-large" }
  | { readonly kind: "invalid-json" };

interface Frame {
  readonly node: Extract<JsonNode, { kind: "object" | "array" }>;
  next: number;
}

export const utf8Length = (text: string): number => {
  let bytes = text.length;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0x800) {
      // A surrogate pair is two units and four bytes.
      bytes += code >= 0xd800 && code <= 0xdfff ? 1 : 2;
    } else if (code >= 0x80) {
      bytes += 1;
    }
  }
  return bytes;
};

/**
 * Writes one node. Returns null as soon as the output passes `maxBytes`, so an
 * oversize result is never built.
 */
export const writeJson = (
  root: JsonNode,
  style: FormatStyle,
  maxBytes: number = MAX_OUTPUT_BYTES,
): string | null => {
  const pretty = style === "beautify";
  const stack: Frame[] = [];
  const parts: string[] = [];
  let bytes = 0;
  let node: JsonNode | null = root;

  const push = (part: string, length: number = part.length): boolean => {
    bytes += length;
    parts.push(part);
    return bytes <= maxBytes;
  };
  const newLine = (depth: number): boolean =>
    !pretty || push(`\n${"  ".repeat(depth)}`);
  const pushSource = (source: string): boolean => push(source, utf8Length(source));

  for (;;) {
    if (node !== null) {
      if (node.kind === "object" || node.kind === "array") {
        if (!push(node.kind === "object" ? "{" : "[")) return null;
        stack.push({ node, next: 0 });
      } else if (!pushSource(node.source)) {
        return null;
      }
      node = null;
    }

    const frame = stack[stack.length - 1];
    if (frame === undefined) {
      return parts.join("");
    }

    const container = frame.node;
    const size =
      container.kind === "object" ? container.members.length : container.items.length;

    if (frame.next === size) {
      stack.pop();
      if (size > 0 && !newLine(stack.length)) return null;
      if (!push(container.kind === "object" ? "}" : "]")) return null;
      continue;
    }

    if (frame.next > 0 && !push(",")) return null;
    if (!newLine(stack.length)) return null;

    if (container.kind === "object") {
      const member = container.members[frame.next];
      if (member === undefined) return null;
      if (!pushSource(member.keySource) || !push(pretty ? ": " : ":")) return null;
      node = member.value;
    } else {
      node = container.items[frame.next] ?? null;
    }
    frame.next += 1;
  }
};

export const formatJsonText = (
  text: string,
  style: FormatStyle,
  maxBytes: number = MAX_OUTPUT_BYTES,
): FormatTextResult => {
  const read = readJson(text);
  if (!read.ok) {
    return { kind: "invalid-json" };
  }

  const output = writeJson(read.root, style, maxBytes);
  return output === null
    ? { kind: "output-too-large" }
    : { kind: "formatted", text: output };
};
