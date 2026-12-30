/**
 * Pure, iterative, strict JSON reader that keeps the source text of numbers and
 * strings, duplicate keys and key order. It never uses recursion, so nesting
 * depth is limited only by memory.
 */

export interface JsonMember {
  /** Decoded key, for comparing keys. */
  readonly key: string;
  /** Key exactly as written, with quotes. */
  readonly keySource: string;
  readonly value: JsonNode;
}

export type JsonNode =
  | { readonly kind: "object"; readonly members: readonly JsonMember[] }
  | { readonly kind: "array"; readonly items: readonly JsonNode[] }
  | { readonly kind: "string"; readonly source: string }
  | { readonly kind: "number"; readonly source: string }
  | { readonly kind: "literal"; readonly source: "true" | "false" | "null" };

export type JsonReadFailure =
  | "value-expected"
  | "property-name-expected"
  | "colon-expected"
  | "comma-expected"
  | "object-not-closed"
  | "array-not-closed"
  | "content-after-end";

export type JsonReadResult =
  | { readonly ok: true; readonly root: JsonNode }
  | { readonly ok: false; readonly failure: JsonReadFailure; readonly offset: number };

type OpenContainer =
  | { readonly node: { readonly kind: "object"; readonly members: JsonMember[] } }
  | { readonly node: { readonly kind: "array"; readonly items: JsonNode[] } };

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const LITERALS = ["true", "false", "null"] as const;
const ESCAPES = '"\\/bfnrt';
const HEX4 = /^[0-9a-fA-F]{4}$/u;

const skipWhitespace = (text: string, offset: number): number => {
  let next = offset;
  for (;;) {
    const code = text.charCodeAt(next);
    if (code !== 32 && code !== 10 && code !== 13 && code !== 9) {
      return next;
    }
    next += 1;
  }
};

/** Returns the offset after the closing quote, or null for an invalid string. */
export const scanString = (text: string, start: number): number | null => {
  if (text[start] !== '"') {
    return null;
  }

  let offset = start + 1;
  while (offset < text.length) {
    const code = text.charCodeAt(offset);
    if (code === 34) {
      return offset + 1;
    }
    if (code < 32) {
      return null;
    }
    if (code !== 92) {
      offset += 1;
      continue;
    }
    const escape = text.charAt(offset + 1);
    if (escape === "u") {
      if (!HEX4.test(text.slice(offset + 2, offset + 6))) {
        return null;
      }
      offset += 6;
    } else if (escape !== "" && ESCAPES.includes(escape)) {
      offset += 2;
    } else {
      return null;
    }
  }

  return null;
};

/** Decodes a string token that this reader accepted. */
export const decodeJsonString = (source: string): string =>
  source.includes("\\") ? (JSON.parse(source) as string) : source.slice(1, -1);

const readScalar = (
  text: string,
  offset: number,
): { readonly node: JsonNode; readonly end: number } | null => {
  if (text[offset] === '"') {
    const end = scanString(text, offset);
    return end === null
      ? null
      : { node: { kind: "string", source: text.slice(offset, end) }, end };
  }

  for (const literal of LITERALS) {
    if (text.startsWith(literal, offset)) {
      return {
        node: { kind: "literal", source: literal },
        end: offset + literal.length,
      };
    }
  }

  NUMBER.lastIndex = offset;
  const match = NUMBER.exec(text);
  return match === null
    ? null
    : { node: { kind: "number", source: match[0] }, end: NUMBER.lastIndex };
};

export const readJson = (text: string): JsonReadResult => {
  const open: OpenContainer[] = [];
  let pendingKey: { readonly key: string; readonly keySource: string } | null = null;
  const roots: JsonNode[] = [];
  let offset = skipWhitespace(text, 0);

  const fail = (failure: JsonReadFailure, at: number): JsonReadResult => ({
    ok: false,
    failure,
    offset: at,
  });

  const attach = (node: JsonNode): void => {
    const parent = open[open.length - 1];
    if (parent === undefined) {
      roots.push(node);
    } else if (parent.node.kind === "array") {
      parent.node.items.push(node);
    } else if (pendingKey !== null) {
      const { key, keySource } = pendingKey;
      parent.node.members.push({ key, keySource, value: node });
      pendingKey = null;
    }
  };

  /** Reads `"key":` and leaves `offset` at the value. */
  const readKey = (): JsonReadFailure | null => {
    const end = scanString(text, offset);
    if (end === null) {
      return "property-name-expected";
    }
    const keySource = text.slice(offset, end);
    pendingKey = { key: decodeJsonString(keySource), keySource };
    offset = skipWhitespace(text, end);
    if (text[offset] !== ":") {
      return "colon-expected";
    }
    offset = skipWhitespace(text, offset + 1);
    return null;
  };

  for (;;) {
    // A value starts at `offset`.
    const char = text[offset];
    if (char === "{" || char === "[") {
      const container: OpenContainer =
        char === "{"
          ? { node: { kind: "object", members: [] } }
          : { node: { kind: "array", items: [] } };
      attach(container.node);
      offset = skipWhitespace(text, offset + 1);

      if (text[offset] !== (char === "{" ? "}" : "]")) {
        open.push(container);
        if (char === "{") {
          const failure = readKey();
          if (failure !== null) {
            return fail(failure, offset);
          }
        }
        continue;
      }
      offset += 1;
    } else {
      const scalar = readScalar(text, offset);
      if (scalar === null) {
        return fail("value-expected", offset);
      }
      attach(scalar.node);
      offset = scalar.end;
    }

    // A value ended. Close containers until a comma starts the next value.
    for (;;) {
      offset = skipWhitespace(text, offset);
      const parent = open[open.length - 1];

      if (parent === undefined) {
        const [root] = roots;
        return offset === text.length && root !== undefined
          ? { ok: true, root }
          : fail("content-after-end", offset);
      }

      const isObject = parent.node.kind === "object";
      if (text[offset] === (isObject ? "}" : "]")) {
        open.pop();
        offset += 1;
        continue;
      }

      if (text[offset] !== ",") {
        if (offset >= text.length) {
          return fail(isObject ? "object-not-closed" : "array-not-closed", offset);
        }
        return fail("comma-expected", offset);
      }

      offset = skipWhitespace(text, offset + 1);
      if (isObject) {
        const failure = readKey();
        if (failure !== null) {
          return fail(failure, offset);
        }
      }
      break;
    }
  }
};
