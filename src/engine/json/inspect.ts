/** Facts about a read document that decide whether a conversion is exact. */

import { decodeJsonString, type JsonNode } from "./reader";

export interface JsonFacts {
  /** A key that one object holds more than once, or null. */
  readonly duplicateKey: string | null;
  /** A number too large for a double, as written, or null. */
  readonly oversizeNumber: string | null;
}

export const inspectJson = (root: JsonNode): JsonFacts => {
  const pending: JsonNode[] = [root];
  let duplicateKey: string | null = null;
  let oversizeNumber: string | null = null;

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.kind === "number") {
      if (!Number.isFinite(Number(node.source))) {
        oversizeNumber ??= node.source;
      }
    } else if (node.kind === "array") {
      for (const item of node.items) {
        pending.push(item);
      }
    } else if (node.kind === "object") {
      const keys = new Set<string>();
      for (const member of node.members) {
        if (keys.has(member.key)) {
          duplicateKey ??= member.key;
        }
        keys.add(member.key);
        pending.push(member.value);
      }
    }
  }

  return { duplicateKey, oversizeNumber };
};

/** The JavaScript value of a scalar that is not a number. */
export const scalarValue = (
  node: Extract<JsonNode, { kind: "string" | "literal" }>,
): string | boolean | null => {
  if (node.kind === "string") {
    return decodeJsonString(node.source);
  }
  return node.source === "null" ? null : node.source === "true";
};
