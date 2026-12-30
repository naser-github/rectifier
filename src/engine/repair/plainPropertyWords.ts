/**
 * Reads strict JSON with one extra value form: an ASCII word after a property
 * colon. Validation keeps only the ranges it can report and never writes JSON.
 */
import { MAX_DIAGNOSTICS } from "../../domain/diagnostics";
import { decodeJsonString, scanString } from "../json/reader";
import type { RepairLimitBreach } from "./limits";
import { MAX_REPAIR_CHANGES, MAX_REPAIR_DEPTH } from "./limits";

export interface PlainWordRange {
  readonly startOffset: number;
  readonly endOffset: number;
}

export type PlainWordScan =
  | { readonly kind: "found"; readonly words: readonly PlainWordRange[] }
  | { readonly kind: "over-limit"; readonly breach: RepairLimitBreach }
  | null;

const MAY_HOLD_WORD =
  /:[ \t\r\n]*(?!(?:true|false|null|True|False|None)(?![A-Za-z]))[A-Za-z]+[ \t\r\n]*[,}]/u;
const WORD = /[A-Za-z]+/uy;
const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/uy;
const SPACE = /[ \t\r\n]*/uy;
const LITERALS = ["true", "false", "null"];
const RESERVED = [...LITERALS, "none", "nil", "undefined", "nan", "inf", "infinity"];
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const MAX_REFUSED_LENGTH = 2 * Math.max(...RESERVED.map(({ length }) => length));

const findRefusedWords = (): ReadonlySet<string> => {
  const refused = new Set(RESERVED);
  for (const left of RESERVED) {
    for (const right of RESERVED) refused.add(left + right);
  }
  for (const literal of LITERALS) {
    for (let i = 0; i <= literal.length; i += 1) {
      const before = literal.slice(0, i);
      const after = literal.slice(i);
      for (const letter of LETTERS) {
        refused.add(before + letter + after);
        if (after !== "") refused.add(before + letter + after.slice(1));
      }
      if (after !== "") refused.add(before + after.slice(1));
      if (after.length >= 2) {
        refused.add(before + after.charAt(1) + after.charAt(0) + after.slice(2));
      }
    }
  }
  return refused;
};

const REFUSED = findRefusedWords();

const endOfSpace = (input: string, offset: number): number => {
  const code = input.charCodeAt(offset);
  if (code !== 32 && code !== 9 && code !== 10 && code !== 13) return offset;
  SPACE.lastIndex = offset;
  SPACE.test(input);
  return SPACE.lastIndex;
};

/** A set for an open object, null for an open array. */
type Container = Set<string> | null;

export const findPlainPropertyWords = (
  input: string,
  retainedRanges: number,
): PlainWordScan => {
  if (!MAY_HOLD_WORD.test(input)) return null;

  const words: PlainWordRange[] = [];
  const open: Container[] = [];
  let count = 0;
  let errorPrefixEnd = 0;
  let offset = endOfSpace(input, 0);
  let property: Set<string> | undefined;

  for (;;) {
    const isPropertyValue = property !== undefined;
    if (property !== undefined) {
      const keyEnd = scanString(input, offset);
      if (keyEnd === null) return null;
      const colon = endOfSpace(input, keyEnd);
      if (input[colon] !== ":") return null;
      const key = decodeJsonString(input.slice(offset, keyEnd));
      if (property.has(key)) return null;
      property.add(key);
      offset = endOfSpace(input, colon + 1);
      property = undefined;
    }

    const char = input.charAt(offset);
    if (char === "{" || char === "[") {
      if (open.length >= MAX_REPAIR_DEPTH) return null;
      const closing = char === "{" ? "}" : "]";
      offset = endOfSpace(input, offset + 1);
      if (input[offset] === closing) {
        offset += 1;
      } else {
        const object = char === "{" ? new Set<string>() : null;
        open.push(object);
        property = object ?? undefined;
        continue;
      }
    } else if (char === '"') {
      const end = scanString(input, offset);
      if (end === null) return null;
      offset = end;
    } else if (char === "-" || (char >= "0" && char <= "9")) {
      NUMBER.lastIndex = offset;
      if (!NUMBER.test(input)) return null;
      offset = NUMBER.lastIndex;
    } else {
      WORD.lastIndex = offset;
      const word = WORD.exec(input)?.[0];
      if (word === undefined) return null;
      const endOffset = WORD.lastIndex;
      if (!LITERALS.includes(word)) {
        const after = input[endOfSpace(input, endOffset)];
        if (!isPropertyValue || (after !== "," && after !== "}")) return null;
        if (word.length <= MAX_REFUSED_LENGTH && REFUSED.has(word.toLowerCase()))
          return null;
        count += 1;
        if (count <= retainedRanges) words.push({ endOffset, startOffset: offset });
        if (count === MAX_DIAGNOSTICS + 1) errorPrefixEnd = offset;
      }
      offset = endOffset;
    }

    // The next token must close a container or start its next item.
    for (;;) {
      offset = endOfSpace(input, offset);
      const container = open[open.length - 1];
      if (container === undefined) {
        if (offset !== input.length || count === 0) return null;
        return count > MAX_REPAIR_CHANGES
          ? { breach: { errorPrefixEnd, limit: "changes" }, kind: "over-limit" }
          : { kind: "found", words };
      }
      if (input[offset] === (container === null ? "]" : "}")) {
        open.pop();
        offset += 1;
        continue;
      }
      if (input[offset] !== ",") return null;
      offset = endOfSpace(input, offset + 1);
      property = container ?? undefined;
      break;
    }
  }
};
