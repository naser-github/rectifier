/**
 * Decides whether a repair may be offered. The search only suggests: here both
 * texts are read again, side by side, with a reader that the search does not
 * use. Nothing is held but the open containers.
 *
 * Every character of the original must be accounted for. It stands unchanged in
 * the repaired text, or an edit covers it. Every edit names its kinds, and each
 * kind has one check here that says where it may stand and what it may write.
 * What has no check is rejected.
 *
 * A likely repair also declares its assumptions. Each has one check in
 * `assumptionChecks.ts`, which says what must be written in its range. An edit of
 * such a kind outside a declared range is rejected, and so is an assumption that
 * changes nothing. A comment may hide a closer, so a repair never takes out a
 * comment and adds a closer. The two assumptions about the whole input have their check
 * in `outerAssumption.ts`. There is at most one of them, and it is declared first.
 *
 * Whatever its kind, no edit may add a separator or closer beside a text that has the
 * same one just inside its quotes. `edgeChecks.ts` looks at that.
 *
 * To add a kind: add it to `SyntaxEditKind`, then its check to `editChecks.ts`,
 * or to the closed list in `structureChanges.ts` when it adds a container. Add
 * its forged repairs to `repairVerifier.test.ts`.
 */
import type {
  RepairAssumption,
  RepairVerificationResult,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../domain/repair";
import { ASSUMPTION_CHECKS } from "./assumptionChecks";
import type { PieceOrigin } from "./edgeChecks";
import { createEdgeWatch } from "./edgeChecks";
import type { Place } from "./editChecks";
import {
  areClearNeighbours,
  hasKindInside,
  INSERTIONS,
  isFormChange,
  isOuterChange,
  isSeparatorChange,
  isTextRewrite,
} from "./editChecks";
import { isSamePiece, isSameText } from "./fingerprint";
import type {
  AssumedPart,
  AssumptionSource,
  SourcePiece,
  SourcePieceKind,
} from "./sourceReader";
import {
  createOriginalReader,
  createSourceReader,
  isStructureChar,
} from "./sourceReader";
import { hasOuterStructure, isOuterEdit, splitAssumptions } from "./outerAssumption";
import { hasOnlyListedStructure, isStructureEdit } from "./structureChanges";
import { verifyPlainPropertyWords } from "./verifyPlainPropertyWords";

type Rejection =
  | "assumption-does-not-fit"
  | "candidate-is-not-strict-json"
  | "closer-beside-a-removed-comment"
  | "data-fingerprint-changed"
  | "edit-does-not-fit-its-kind"
  | "edits-do-not-match-candidate"
  | "separator-may-stand-in-text"
  | "structure-change-is-not-listed"
  | "syntax-edit-overlaps-protected-data"
  | "text-may-hold-a-property";

/** What an accepted repair keeps. */
type Preservation = "exact-source" | "same-meaning";

const NO_ASSUMPTIONS: readonly RepairAssumption[] = [];

type Verdict = { readonly keeps: Preservation } | { readonly rejection: Rejection };

const reject = (rejection: Rejection): Verdict => ({ rejection });

export const verifyRepairCandidate = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[] = NO_ASSUMPTIONS,
): RepairVerificationResult => {
  const verdict = judge(originalText, repairedText, edits, assumptions);

  if ("rejection" in verdict) {
    return { dataPreserved: false, reason: verdict.rejection, result: "rejected" };
  }
  return assumptions.length > 0
    ? { dataPreserved: false, preservation: "with-assumptions", result: "verified" }
    : { dataPreserved: true, preservation: verdict.keeps, result: "verified" };
};

const judge = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
): Verdict => {
  if (!isReplay(originalText, repairedText, edits)) {
    return reject("edits-do-not-match-candidate");
  }
  if (!isStrictJson(repairedText)) return reject("candidate-is-not-strict-json");
  if (assumptions[0]?.kind === "plain-property-word") {
    return verifyPlainPropertyWords(originalText, repairedText, edits, assumptions)
      ? { keeps: "exact-source" }
      : reject("assumption-does-not-fit");
  }
  if (
    assumptions.some(({ kind }) => kind === "comment") &&
    edits.some(({ replacement }) => /[\]}]/u.test(replacement))
  ) {
    return reject("closer-beside-a-removed-comment");
  }
  const { inner, outer } = splitAssumptions(assumptions);
  const { read } = createAssumptions(originalText, inner);
  // Outer edits need their declared assumption.
  const hasListedStructure =
    outer === null
      ? !edits.some(isOuterEdit) && hasOnlyListedStructure(originalText, edits, read)
      : hasOuterStructure(originalText, repairedText, edits, outer, read);
  if (!hasListedStructure) return reject("structure-change-is-not-listed");
  return comparePieces(originalText, repairedText, edits, inner);
};

/**
 * Whether the repaired text is the original with exactly these edits, given in
 * the order of the text, and nothing else.
 */
const isReplay = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
): boolean => {
  let original = 0;
  let repaired = 0;

  const isNext = (text: string): boolean => {
    const isFound = repairedText.startsWith(text, repaired);
    repaired += text.length;
    return isFound;
  };

  for (const { endOffset, replacement, startOffset, type } of edits) {
    if (
      !Number.isInteger(startOffset) ||
      !Number.isInteger(endOffset) ||
      startOffset < original ||
      endOffset < startOffset ||
      endOffset > originalText.length ||
      type !== typeOf(endOffset - startOffset, replacement) ||
      !isNext(originalText.slice(original, startOffset)) ||
      !isNext(replacement)
    ) {
      return false;
    }
    original = endOffset;
  }

  return isNext(originalText.slice(original)) && repaired === repairedText.length;
};

const typeOf = (removed: number, replacement: string): SyntaxEdit["type"] =>
  removed === 0 ? "insert" : replacement === "" ? "remove" : "replace";

const isStrictJson = (input: string): boolean => {
  try {
    JSON.parse(input);
    return true;
  } catch {
    return false;
  }
};

/** An edit that writes more than syntax is a change of data. */
const misfit = ({ replacement }: SyntaxEdit): Verdict =>
  reject(
    /^[\s{}[\]:,"]*$/u.test(replacement)
      ? "edit-does-not-fit-its-kind"
      : "data-fingerprint-changed",
  );

/** Bits, because the open containers can be many. */
type Separators = number;
const NO_SEPARATOR: Separators = 0;
/** Also a comma that is missing. */
const COMMA: Separators = 1;
const SEMICOLON: Separators = 2;

/** Reads the repaired text, and says whether each piece is the expected one. */
const createRepairedReader = (originalText: string, repairedText: string) => {
  const readPiece = createSourceReader(repairedText);
  const open: ("{" | "[")[] = [];
  /** What separates the items of each open container so far. */
  const separators: Separators[] = [];
  /** Whether an edit wrote the opener of each open container. */
  const isAdded: boolean[] = [];
  /** The depths of the open lists that need both brackets from the original. */
  const needing = new Set<number>();
  let hasNeededBrackets = true;
  /** Whether only a comma stands between here and an object that an edit closed. */
  let isBehindAddedBrace = false;
  const edges = createEdgeWatch(repairedText);

  const take = (
    kind: SourcePieceKind,
    startOffset: number,
    endOffset: number,
    isWritten = false,
    origin: PieceOrigin = "kept",
  ): SourcePiece | null => {
    if (kind !== ",") isBehindAddedBrace = isWritten && kind === "}";
    if (kind === "{" || kind === "[") {
      open.push(kind);
      separators.push(NO_SEPARATOR);
      isAdded.push(isWritten);
    }
    if (kind === "}" || kind === "]") {
      const isOpenerAdded = isAdded.pop();
      if (needing.delete(open.length) && (isWritten || isOpenerAdded !== false)) {
        hasNeededBrackets = false;
      }
      open.pop();
      separators.pop();
    }
    const piece = readPiece();
    if (
      piece?.kind !== kind ||
      piece.startOffset !== startOffset ||
      piece.endOffset !== endOffset
    ) {
      return null;
    }
    edges.note(piece, origin);
    return piece;
  };

  return {
    container: () => open.at(-1),
    hasClearEdges: edges.isClear,
    hasNeededBrackets: () => hasNeededBrackets,
    isAtEnd: () => readPiece() === null,
    /**
     * The open list must have an opener and a closer that no edit wrote. What stands
     * behind an object without its closer may belong to that object.
     */
    needsOwnBrackets: () => {
      needing.add(open.length);
      if (isBehindAddedBrace) hasNeededBrackets = false;
    },
    /**
     * Notes how the original separates the items of the open container. False for
     * a list that has both: in `[1,5;2,5]` the commas may belong to numbers.
     */
    noteSeparator(separator: Separators): boolean {
      if (open.at(-1) !== "[") return true;
      const all = (separators[open.length - 1] ?? NO_SEPARATOR) | separator;
      separators[open.length - 1] = all;
      return all !== (COMMA | SEMICOLON);
    },
    /** Reads one piece of the original, with the same data, at its new place. */
    takeKept(piece: SourcePiece, shift: number): boolean {
      const { endOffset, kind, startOffset } = piece;
      // None of them has a place in strict JSON as it is.
      if (
        kind === "comment" ||
        kind === "broken" ||
        kind === "bare-name" ||
        kind === "loose-number" ||
        kind === "=" ||
        kind === ";"
      ) {
        return false;
      }

      const kept = take(kind, startOffset + shift, endOffset + shift);
      return (
        kept !== null &&
        (isStructureChar(kind) || isSamePiece(originalText, piece, repairedText, kept))
      );
    },
    /** Reads one text whose length changed by `growth`, with the same meaning. */
    takeRewritten(piece: SourcePiece, shift: number, growth: number): boolean {
      const { endOffset, kind, startOffset } = piece;
      const kept = take(kind, startOffset + shift, endOffset + shift + growth);
      return kept !== null && isSameText(originalText, piece, repairedText, kept);
    },
    /** Reads the piece that an assumption stands for. */
    takeAssumed: (kind: SourcePieceKind, startOffset: number, length: number) =>
      take(kind, startOffset, startOffset + length) !== null,
    /** Reads the text or number that a bare name or a loose number became. */
    takeForm: ({ kind, startOffset }: SourcePiece, shift: number, length: number) =>
      take(
        kind === "bare-name" ? "string" : "number",
        startOffset + shift,
        startOffset + shift + length,
      ) !== null,
    /** Reads what an edit wrote. It is structure, one character at a time. */
    takeWritten: (
      text: string,
      startOffset: number,
      origin: PieceOrigin = "added",
    ): boolean =>
      Array.from(text).every(
        (char, index) =>
          isStructureChar(char) &&
          take(char, startOffset + index, startOffset + index + 1, true, origin) !==
            null,
      ),
  };
};

const isQuoteKind = (kind: SyntaxEditKind | undefined): boolean =>
  kind === "single-quote-delimiters" || kind === "other-quote-delimiters";

const isOwnEdit = ({ kinds }: SyntaxEdit, { assumption }: AssumedPart): boolean =>
  kinds.length === 1 && kinds[0] === assumption.kind;

/**
 * Gives the declared assumptions to the reader, and keeps those that are only a
 * space, because they are no piece. It ends at the first one that does not fit.
 */
const createAssumptions = (
  originalText: string,
  assumptions: readonly RepairAssumption[],
) => {
  let spaces: AssumedPart[] = [];
  let spaceIndex = 0;
  let index = 0;
  let end = 0;
  let used = 0;

  const read: AssumptionSource = () => {
    const assumption = assumptions[index];
    if (assumption === undefined) return null;
    const { endOffset, kind, startOffset } = assumption;
    if (startOffset < end || endOffset <= startOffset) return null;
    if (endOffset > originalText.length) return null;
    const part = ASSUMPTION_CHECKS[kind]?.(originalText, { endOffset, startOffset });
    if (part === null || part === undefined) return null;

    index += 1;
    end = endOffset;
    const assumed = { ...part, assumption };
    if (part.kind === null) spaces.push(assumed);
    return assumed;
  };

  return {
    areAllUsed: () => used === assumptions.length,
    read,
    /** Whether this edit is exactly the next assumed space. */
    takeSpace(edit: SyntaxEdit): boolean {
      const space = spaces[spaceIndex];
      if (
        space === undefined ||
        !isOwnEdit(edit, space) ||
        edit.startOffset !== space.assumption.startOffset ||
        edit.endOffset !== space.assumption.endOffset ||
        edit.replacement !== space.written
      ) {
        return false;
      }
      used += 1;
      spaceIndex += 1;
      if (spaceIndex === spaces.length) {
        spaces = [];
        spaceIndex = 0;
      }
      return true;
    },
    /** Whether these edits write exactly what the assumption means. */
    takePiece(part: AssumedPart, inside: readonly SyntaxEdit[]): boolean {
      const { endOffset, startOffset } = part.assumption;
      let written = "";
      let at = startOffset;
      for (const edit of inside) {
        written += originalText.slice(at, edit.startOffset) + edit.replacement;
        at = edit.endOffset;
      }
      written += originalText.slice(at, endOffset);
      used += 1;
      return (
        at <= endOffset &&
        written === part.written &&
        inside.some((edit) => isOwnEdit(edit, part)) &&
        inside.every((edit) => hasKindInside(originalText, edit, part.assumption))
      );
    },
  };
};

/**
 * Whether the pieces behind a text without its closing quote are what its assumption
 * needs. A text at the end of the input may be cut, so its end is never assumed. A
 * comment behind it says nothing.
 */
const hasItsNeighbours = (
  { assumption }: AssumedPart,
  next: SourcePiece | null,
  afterNext: SourcePiece | null,
): boolean => {
  switch (assumption.kind) {
    case "missing-line-quote":
      return next !== null;
    case "missing-name-quote":
      return next?.kind === ":" && afterNext?.kind === "string";
    default:
      return true;
  }
};

const PROPERTY_SIGNS = ":=\uff1a\uff1d";

/**
 * Whether an assumed text could be a whole property, as in `"age: 5`. There the quote
 * may be missing in front of the colon as well.
 */
const mayHoldProperty = ({ assumption, written }: AssumedPart): boolean => {
  if (
    assumption.kind !== "missing-line-quote" &&
    assumption.kind !== "line-break-in-text"
  ) {
    return false;
  }
  // As it is read, so that an escaped colon is one too.
  const read = String(JSON.parse(written));
  return Array.from(PROPERTY_SIGNS).some((sign) => read.includes(sign));
};

/** Whether a colon is the last character in front of here that is not a space. */
const isBehindColon = (text: string, offset: number): boolean => {
  let at = offset - 1;
  while (at >= 0 && /\s/u.test(text.charAt(at))) at -= 1;
  return text.charAt(at) === ":";
};

const comparePieces = (
  originalText: string,
  repairedText: string,
  edits: readonly SyntaxEdit[],
  assumptions: readonly RepairAssumption[],
): Verdict => {
  const assumed = createAssumptions(originalText, assumptions);
  const readOriginal = createOriginalReader(originalText, assumed.read);
  const repaired = createRepairedReader(originalText, repairedText);
  let editIndex = 0;
  /** How far the repaired text is ahead of the original. */
  let shift = 0;
  let keeps: Preservation = "exact-source";

  /** Its kinds must explain all of the inserted text, one after another. */
  const isExplained = (edit: SyntaxEdit, place: Omit<Place, "container">): boolean => {
    let written = 0;
    for (const kind of edit.kinds) {
      const check = INSERTIONS[kind];
      const [text] = check?.text.exec(edit.replacement.slice(written)) ?? [];
      if (
        text === undefined ||
        check?.fits({ ...place, container: repaired.container() }, text) !== true ||
        !repaired.takeWritten(text, edit.startOffset + shift + written) ||
        (text === "," && !repaired.noteSeparator(COMMA))
      ) {
        return false;
      }
      written += text.length;
    }
    return written > 0 && written === edit.replacement.length;
  };

  let previous: SourcePiece | null = null;
  let piece = readOriginal();
  let next = readOriginal();
  let afterNext = readOriginal();
  /** A comma was removed because a closer must come. */
  let isCloserDue = false;

  for (;;) {
    // First the edits between the previous piece and this one.
    const gapEnd = piece?.startOffset ?? originalText.length;
    let edit = edits[editIndex];
    while (edit !== undefined && edit.endOffset <= gapEnd) {
      const offset = edit.startOffset;
      const isAccepted =
        assumed.takeSpace(edit) ||
        isOuterChange(originalText, edit, previous, piece) ||
        (edit.type === "insert" &&
          (isStructureEdit(edit) || isOuterEdit(edit)
            ? repaired.takeWritten(edit.replacement, offset + shift)
            : isExplained(edit, {
                afterNext: next,
                endOfText: originalText.length,
                next: piece,
                offset,
                previous,
              })));
      if (!isAccepted) return misfit(edit);

      shift += edit.replacement.length - (edit.endOffset - edit.startOffset);
      editIndex += 1;
      edit = edits[editIndex];
    }

    if (piece === null) break;
    if (!areClearNeighbours(originalText, previous, piece)) {
      return reject("edit-does-not-fit-its-kind");
    }

    const isUnchanged =
      piece.assumed === undefined &&
      (edit === undefined || edit.startOffset >= piece.endOffset);
    if ((isUnchanged || piece.assumed !== undefined) && isCloserDue) {
      if (piece.kind !== "}" && piece.kind !== "]") {
        return reject("edit-does-not-fit-its-kind");
      }
      isCloserDue = false;
    }
    if (
      (piece.kind === "," || piece.kind === ";") &&
      !repaired.noteSeparator(piece.kind === "," ? COMMA : SEMICOLON)
    ) {
      return reject("edit-does-not-fit-its-kind");
    }

    if (piece.assumed !== undefined) {
      const { assumed: part, endOffset } = piece;
      if (!hasItsNeighbours(part, next, afterNext)) {
        return reject("assumption-does-not-fit");
      }
      const inside: SyntaxEdit[] = [];
      while (
        edit !== undefined &&
        (edit.startOffset < endOffset ||
          // The quote that ends the text. What follows it stands in the next gap.
          (edit.startOffset === endOffset &&
            edit.type === "insert" &&
            isOwnEdit(edit, part)))
      ) {
        inside.push(edit);
        editIndex += 1;
        edit = edits[editIndex];
      }
      const { length } = part.written;
      if (mayHoldProperty(part)) {
        // The only places where it is surely a value. Whether a list has both of its
        // brackets is known at its end.
        const container = repaired.container();
        const isWholeInput = previous === null && next === null;
        const isValueOfName =
          container === "{" &&
          previous?.kind === ":" &&
          isBehindColon(repairedText, piece.startOffset + shift);
        if (container === "[") repaired.needsOwnBrackets();
        else if (!isValueOfName && !(container === undefined && isWholeInput)) {
          return reject("text-may-hold-a-property");
        }
      }
      if (
        !assumed.takePiece(part, inside) ||
        !repaired.takeAssumed(piece.kind, piece.startOffset + shift, length)
      ) {
        return reject("assumption-does-not-fit");
      }
      shift += length - (endOffset - piece.startOffset);
    } else if (edit === undefined || isUnchanged) {
      if (!repaired.takeKept(piece, shift)) return reject("data-fingerprint-changed");
    } else if (
      isStructureChar(piece.kind) ||
      piece.kind === "=" ||
      piece.kind === ";"
    ) {
      const container = repaired.container();
      const isNewStructure = isStructureEdit(edit);
      const isAccepted =
        (isNewStructure ||
          isSeparatorChange(edit, piece, { afterNext, container, next, previous })) &&
        repaired.takeWritten(
          edit.replacement,
          edit.startOffset + shift,
          // Another separator in its place is not one that was missing.
          isNewStructure ? "added" : "kept",
        );
      if (!isAccepted) return misfit(edit);
      if (edit.kinds[0] === "trailing-comma") isCloserDue = true;

      shift += edit.replacement.length - (edit.endOffset - edit.startOffset);
      editIndex += 1;
    } else if (piece.kind === "bare-name" || piece.kind === "loose-number") {
      const { length } = edit.replacement;
      if (!isFormChange(originalText, edit, piece, repaired.container())) {
        return misfit(edit);
      }
      if (!repaired.takeForm(piece, shift, length)) {
        return reject("data-fingerprint-changed");
      }
      if (piece.kind === "loose-number") keeps = "same-meaning";
      shift += length - (edit.endOffset - edit.startOffset);
      editIndex += 1;
    } else {
      const inside: SyntaxEdit[] = [];
      let growth = 0;
      while (edit !== undefined && edit.startOffset < piece.endOffset) {
        inside.push(edit);
        growth += edit.replacement.length - (edit.endOffset - edit.startOffset);
        editIndex += 1;
        edit = edits[editIndex];
      }
      if (!isTextRewrite(originalText, inside, piece)) {
        return reject("syntax-edit-overlaps-protected-data");
      }
      // Only its quotes changed: then the source between them is the same.
      const isExact = inside.every(({ kinds }) => isQuoteKind(kinds[0]));
      if (
        !(isExact
          ? repaired.takeKept(piece, shift)
          : repaired.takeRewritten(piece, shift, growth))
      ) {
        return reject("data-fingerprint-changed");
      }
      if (!isExact) keeps = "same-meaning";
      shift += growth;
    }

    previous = piece;
    piece = next;
    next = afterNext;
    afterNext = readOriginal();
  }

  if (!assumed.areAllUsed()) return reject("assumption-does-not-fit");
  if (!repaired.hasNeededBrackets()) return reject("text-may-hold-a-property");
  if (!repaired.hasClearEdges()) return reject("separator-may-stand-in-text");
  return repaired.isAtEnd() ? { keeps } : reject("data-fingerprint-changed");
};
