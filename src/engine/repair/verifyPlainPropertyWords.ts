import type { RepairAssumption, SyntaxEdit } from "../../domain/repair";
import { checkPlainPropertyWord } from "./assumptionChecks";
import { createSourceReader } from "./sourceReader";

/**
 * The caller already proved strict JSON and replay. Find each replacement at a
 * complete property value in that document and check that every key is unique.
 * A verified assumption gives permission for exactly one word replacement.
 */
export const verifyPlainPropertyWords = (
  original: string,
  repaired: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
): boolean => {
  if (edits.length !== assumptions.length) return false;

  const read = createSourceReader(repaired);
  const objects: Set<string>[] = [];
  let index = 0;
  let shift = 0;
  let previous = null;
  let part = read();

  while (part !== null) {
    const next = read();
    if (part.kind === "{") {
      objects.push(new Set<string>());
    } else if (part.kind === "}") {
      objects.pop();
    } else if (part.kind === "string" && next?.kind === ":") {
      const name = repaired.slice(part.startOffset, part.endOffset);
      const key = name.includes("\\")
        ? (JSON.parse(name) as string)
        : name.slice(1, -1);
      const keys = objects[objects.length - 1];
      if (keys === undefined || keys.has(key)) return false;
      keys.add(key);
    }

    const edit = edits[index];
    if (edit !== undefined && edit.startOffset + shift < part.endOffset) {
      const assumption = assumptions[index];
      if (
        assumption?.kind !== "plain-property-word" ||
        edit.kinds.length !== 1 ||
        edit.kinds[0] !== assumption.kind ||
        edit.type !== "replace" ||
        edit.startOffset !== assumption.startOffset ||
        edit.endOffset !== assumption.endOffset ||
        part.kind !== "string" ||
        part.startOffset !== edit.startOffset + shift ||
        part.endOffset !== part.startOffset + edit.replacement.length ||
        previous?.kind !== ":" ||
        (next?.kind !== "," && next?.kind !== "}")
      ) {
        return false;
      }

      if (checkPlainPropertyWord(original, assumption)?.written !== edit.replacement) {
        return false;
      }
      shift += 2;
      index += 1;
    }

    previous = part;
    part = next;
  }
  return index === edits.length;
};
