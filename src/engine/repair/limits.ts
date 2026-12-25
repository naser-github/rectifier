/**
 * Caps on what Repair JSON works on. Tokens, fixes and open containers each take
 * memory, so a 10 MB input made of errors would need gigabytes. This pass
 * allocates nothing and runs before any of them is built. Valid JSON is never
 * checked against these limits.
 */
import { MAX_DIAGNOSTICS } from "../../domain/diagnostics";

export const MAX_REPAIR_DEPTH = 100_000;
/** A change is one fix, or one single-quoted string. */
export const MAX_REPAIR_CHANGES = 1_000_000;

export interface RepairLimitBreach {
  readonly limit: "changes" | "depth";
  /** The text before this offset is small enough to list errors for. */
  readonly errorPrefixEnd: number;
}

/** What was read last, which decides whether the next item needs a change. */
type Last = "comma" | "other" | "value";

// Space, tab, line feed and carriage return.
const isWhitespace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 13;

// ASCII letters, digits and _ $ + - . make a word. Other ASCII is junk.
const WORD_CHARS = /[\w$+\-.]|\P{ASCII}/u;
const STRUCTURE = "{}[]:,\"'/";

const endOfString = (input: string, start: number): number => {
  const quote = input.charCodeAt(start);
  let offset = start + 1;
  while (offset < input.length) {
    const code = input.charCodeAt(offset);
    if (code === quote) return offset + 1;
    offset += code === 92 ? 2 : 1;
  }
  return input.length;
};

const endOfComment = (input: string, start: number): number => {
  if (input[start + 1] === "*") {
    const close = input.indexOf("*/", start + 2);
    return close < 0 ? input.length : close + 2;
  }
  let offset = start;
  while (offset < input.length && input[offset] !== "\n" && input[offset] !== "\r") {
    offset += 1;
  }
  return offset;
};

export const findRepairLimitBreach = (input: string): RepairLimitBreach | null => {
  let depth = 0;
  let changes = 0;
  let errorPrefixEnd = -1;
  let last: Last = "other";
  let offset = 0;

  const change = (): void => {
    changes += 1;
    if (changes === MAX_DIAGNOSTICS + 1) errorPrefixEnd = offset;
  };
  const value = (): void => {
    if (last === "value") change();
    last = "value";
  };

  while (offset < input.length) {
    const char = input.charAt(offset);
    let next = offset + 1;

    if (isWhitespace(input.charCodeAt(offset))) {
      offset = next;
      continue;
    }

    if (char === '"' || char === "'") {
      value();
      if (char === "'") change();
      next = endOfString(input, offset);
    } else if (char === "/" && (input[next] === "/" || input[next] === "*")) {
      next = endOfComment(input, offset);
    } else if (char === "{" || char === "[") {
      if (last === "value") change();
      depth += 1;
      last = "other";
    } else if (char === "}" || char === "]") {
      if (last === "comma") change();
      depth = Math.max(0, depth - 1);
      last = "value";
    } else if (char === ",") {
      if (last !== "value") change();
      last = "comma";
    } else if (char === ":") {
      last = "other";
    } else if (WORD_CHARS.test(char)) {
      value();
      while (
        next < input.length &&
        !isWhitespace(input.charCodeAt(next)) &&
        !STRUCTURE.includes(input.charAt(next)) &&
        WORD_CHARS.test(input.charAt(next))
      ) {
        next += 1;
      }
    } else {
      change();
      last = "value";
    }

    const limit =
      depth > MAX_REPAIR_DEPTH
        ? "depth"
        : changes > MAX_REPAIR_CHANGES
          ? "changes"
          : null;
    if (limit !== null) {
      return { errorPrefixEnd: errorPrefixEnd < 0 ? offset : errorPrefixEnd, limit };
    }
    offset = next;
  }

  return null;
};
