/**
 * The verifier's check of the two assumptions about the whole input: several documents
 * belong in one list, or properties without braces belong to one object. It belongs to
 * the verifier, so it reads the original with nothing that the search uses.
 *
 * The original alone says which brackets, commas and braces the repair must write.
 * All of them, and no others, must be there. Inside, only the changes of a closed list
 * may stand beside them. A closer is not one of them: when one is missing, nothing says
 * where a document or an object ends.
 */
import type {
  RepairAssumption,
  RepairAssumptionKind,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../domain/repair";
import type { AssumptionSource, SourcePiece } from "./sourceReader";
import { createOriginalReader, createSourceReader } from "./sourceReader";

type OuterKind = Extract<
  RepairAssumptionKind,
  "documents-to-array" | "missing-outer-braces"
>;

const isOuterKind = (kind: SyntaxEditKind | undefined): kind is OuterKind =>
  kind === "documents-to-array" || kind === "missing-outer-braces";

/** An edit that writes a part of the outer list or braces, and nothing else. */
export const isOuterEdit = ({ kinds, type }: SyntaxEdit): boolean =>
  type === "insert" && kinds.length === 1 && isOuterKind(kinds[0]);

/** What may stand beside the outer edits. */
const COMPANIONS: ReadonlySet<SyntaxEditKind> = new Set<SyntaxEditKind>([
  "byte-order-mark",
  "code-fence",
  "control-character",
  "escaped-single-quote",
  "extra-comma",
  "final-semicolon",
  "line-break-in-text",
  "missing-colon",
  "missing-comma",
  "missing-line-quote",
  "missing-name-quote",
  "non-breaking-space",
  "number-form",
  "other-quote-delimiters",
  "python-word",
  "single-quote-delimiters",
  "trailing-comma",
  "unescaped-double-quote",
  "unquoted-name",
  "wrong-colon",
  "wrong-comma",
]);

/** The one about the whole input, if there is one, and those inside it. */
export const splitAssumptions = (
  assumptions: readonly RepairAssumption[],
): {
  readonly inner: readonly RepairAssumption[];
  readonly outer: RepairAssumption | null;
} => {
  const [first] = assumptions;
  return first !== undefined && isOuterKind(first.kind)
    ? { inner: assumptions.slice(1), outer: first }
    : { inner: assumptions, outer: null };
};

/** Whether the outer edits are exactly those that the assumption needs. */
export const hasOuterStructure = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
  assumption: RepairAssumption,
  readAssumption: AssumptionSource,
): boolean => {
  const { kind } = assumption;
  const outerEdits: SyntaxEdit[] = [];
  for (const edit of edits) {
    if (isOuterEdit(edit) && edit.kinds[0] === kind) outerEdits.push(edit);
    else if (!edit.kinds.every((name) => COMPANIONS.has(name))) return false;
  }

  let index = 0;
  const isWritten = (offset: number, replacement: string): boolean => {
    const edit = outerEdits[index];
    index += 1;
    return edit?.startOffset === offset && edit.replacement === replacement;
  };
  const readPiece = createOriginalReader(originalText, readAssumption);
  const fits =
    kind === "documents-to-array"
      ? areDocuments(originalText, assumption, readPiece, isWritten)
      : areProperties(assumption, readPiece, isWritten) &&
        hasDifferentNames(repairedText);
  return fits && index === outerEdits.length;
};

type ReadPiece = () => SourcePiece | null;
type IsWritten = (offset: number, replacement: string) => boolean;

/** Notes the open containers. False for a closer that does not match its opener. */
const createNesting = () => {
  const open: string[] = [];
  return {
    isOutside: () => open.length === 0,
    take: ({ kind }: SourcePiece): boolean => {
      if (kind === "{" || kind === "[") open.push(kind);
      if (kind === "}") return open.pop() === "{";
      if (kind === "]") return open.pop() === "[";
      return true;
    },
  };
};

/** Between two documents stand only spaces, with at least one line break. */
const LINE_GAP = /^[ \t]*[\n\r][ \t\n\r]*$/u;

/** At least two complete objects or lists, each of which starts on a new line. */
const areDocuments = (
  text: string,
  { endOffset, startOffset }: RepairAssumption,
  readPiece: ReadPiece,
  isWritten: IsWritten,
): boolean => {
  const nesting = createNesting();
  let documents = 0;
  let end = -1;

  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (nesting.isOutside()) {
      if (piece.kind === ";") {
        if (readPiece() !== null) return false;
        break;
      }
      if (piece.kind !== "{" && piece.kind !== "[") return false;
      const fits =
        documents === 0
          ? piece.startOffset === startOffset && isWritten(startOffset, "[")
          : LINE_GAP.test(text.slice(end, piece.startOffset)) && isWritten(end, ",");
      if (!fits) return false;
      documents += 1;
    }
    if (!nesting.take(piece)) return false;
    end = piece.endOffset;
  }
  return (
    documents > 1 && nesting.isOutside() && end === endOffset && isWritten(end, "]")
  );
};

/** What can be the last piece of a value. */
const VALUE_ENDS: ReadonlySet<SourcePiece["kind"]> = new Set([
  "literal",
  "loose-number",
  "number",
  "string",
  "]",
  "}",
] as const);

/** A name in its own quotes and its colon first, and a complete value at the end. */
const areProperties = (
  { endOffset, startOffset }: RepairAssumption,
  readPiece: ReadPiece,
  isWritten: IsWritten,
): boolean => {
  const name = readPiece();
  if (name?.kind !== "string" || name.assumed !== undefined) return false;
  if (readPiece()?.kind !== ":") return false;
  if (name.startOffset !== startOffset || !isWritten(startOffset, "{")) return false;

  const nesting = createNesting();
  let last: SourcePiece | null = null;
  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (piece.kind === ";" && nesting.isOutside()) {
      const next = readPiece();
      // The last one of all stands behind the object. Any other one is a comma.
      if (next === null) break;
      if (!nesting.take(next)) return false;
      last = next;
      continue;
    }
    if (!nesting.take(piece)) return false;
    last = piece;
  }
  return (
    last !== null &&
    VALUE_ENDS.has(last.kind) &&
    nesting.isOutside() &&
    last.endOffset === endOffset &&
    isWritten(endOffset, "}")
  );
};

/** A name that comes back may be the first one of the next object. */
const hasDifferentNames = (repairedText: string): boolean => {
  const readPiece = createSourceReader(repairedText);
  const names = new Set<unknown>();
  let depth = 0;
  let previous: SourcePiece | null = null;
  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (piece.kind === "{" || piece.kind === "[") depth += 1;
    if (piece.kind === "}" || piece.kind === "]") depth -= 1;
    if (piece.kind === ":" && depth === 1 && previous !== null) {
      const name: unknown = JSON.parse(
        repairedText.slice(previous.startOffset, previous.endOffset),
      );
      if (names.has(name)) return false;
      names.add(name);
    }
    previous = piece;
  }
  return true;
};
