/**
 * The closed list of repairs that add a container. Each entry says from the
 * original text alone which edits the change must have. The verifier accepts
 * those edits and no others, so nothing here is left to judge.
 *
 * To add one: add its kind to `StructureChangeKind`, its entry to
 * `EXPECTED_EDITS`, and its forged repairs to `repairVerifier.test.ts`.
 */
import type {
  FormChangeKind,
  OuterChangeKind,
  RepairAssumptionKind,
  StructureChangeKind,
  SyntaxEdit,
  SyntaxEditKind,
  TextChangeKind,
} from "../../domain/repair";
import { isScalar } from "./editChecks";
import type { AssumptionSource, SourcePiece } from "./sourceReader";
import { createOriginalReader } from "./sourceReader";

type ExpectedEdit = Pick<SyntaxEdit, "endOffset" | "replacement" | "startOffset">;

/** All that a structure change needs to know about the original text. */
interface Outline {
  readonly count: number;
  readonly first: SourcePiece | undefined;
  /** At most four, in the order of the text. */
  readonly last: readonly SourcePiece[];
  /** How many containers are open in front of the last piece. */
  readonly depth: number;
  /** Nothing follows the end of the first value. */
  readonly isOneDocument: boolean;
}

const LAST_PIECES = 4;

const readOutline = (text: string, readAssumption?: AssumptionSource): Outline => {
  const readPiece = createOriginalReader(text, readAssumption);
  const last: SourcePiece[] = [];
  let first: SourcePiece | undefined;
  let count = 0;
  let depth = 0;
  let isOneDocument = true;

  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    const previous = last.at(-1)?.kind;
    if (previous === "{" || previous === "[") depth += 1;
    if (previous === "}" || previous === "]") depth -= 1;
    if (count > 0 && depth === 0) isOneDocument = false;

    first ??= piece;
    count += 1;
    last.push(piece);
    if (last.length > LAST_PIECES) last.shift();
  }

  return { count, depth, first, isOneDocument, last };
};

/**
 * Two scalars that touch may be one broken value, and `1 +2` may be a sum. A change
 * never writes something between them then.
 */
const areApart = (first: SourcePiece, second: SourcePiece): boolean =>
  isScalar(first) &&
  isScalar(second) &&
  first.kind !== "loose-number" &&
  second.kind !== "loose-number" &&
  first.endOffset < second.startOffset;

const insert = (offset: number, replacement: string): ExpectedEdit => ({
  endOffset: offset,
  replacement,
  startOffset: offset,
});

/** A text and one more scalar, and nothing else. */
const pair =
  (opener: string, separator: string, closer: string) =>
  ({ count, last: [name, value] }: Outline): readonly ExpectedEdit[] | null =>
    count === 2 &&
    name?.kind === "string" &&
    value !== undefined &&
    areApart(name, value)
      ? [
          insert(name.startOffset, opener),
          insert(name.endOffset, separator),
          insert(value.endOffset, closer),
        ]
      : null;

/** One object that ends with `: value value }`. */
const lastValues =
  (
    edits: (
      value: SourcePiece,
      extra: SourcePiece,
      closer: SourcePiece,
    ) => readonly ExpectedEdit[],
  ) =>
  ({ depth, first, isOneDocument, last }: Outline): readonly ExpectedEdit[] | null => {
    const [colon, value, extra, closer] = last;
    return isOneDocument &&
      first?.kind === "{" &&
      depth === 1 &&
      colon?.kind === ":" &&
      value !== undefined &&
      extra !== undefined &&
      areApart(value, extra) &&
      closer?.kind === "}"
      ? edits(value, extra, closer)
      : null;
  };

const EXPECTED_EDITS: Readonly<
  Record<StructureChangeKind, (outline: Outline) => readonly ExpectedEdit[] | null>
> = {
  "last-values-to-array": lastValues((value, extra) => [
    insert(value.startOffset, "["),
    insert(value.endOffset, ","),
    insert(extra.endOffset, "]"),
  ]),
  "object-and-value-to-array": lastValues((value, _extra, closer) => [
    insert(0, "["),
    insert(value.endOffset, "},"),
    {
      endOffset: closer.endOffset,
      replacement: "]",
      startOffset: closer.startOffset,
    },
  ]),
  "pair-to-array": pair("[", ",", "]"),
  "pair-to-object": pair("{", ":", "}"),
};

/** They change no structure, so they may stand beside a structure change. */
const COMPANIONS: ReadonlySet<SyntaxEditKind> = new Set<
  FormChangeKind | OuterChangeKind | RepairAssumptionKind | TextChangeKind
>([
  "byte-order-mark",
  "code-fence",
  "control-character",
  "escaped-single-quote",
  "line-break-in-text",
  "missing-line-quote",
  "missing-name-quote",
  "non-breaking-space",
  "number-form",
  "other-quote-delimiters",
  "python-word",
  "single-quote-delimiters",
  "unescaped-double-quote",
  "unquoted-name",
]);

const isStructureChangeKind = (
  kind: SyntaxEditKind | undefined,
): kind is StructureChangeKind =>
  kind !== undefined && Object.hasOwn(EXPECTED_EDITS, kind);

/** An edit of a structure change is never joined with another one. */
export const isStructureEdit = ({ kinds }: SyntaxEdit): boolean =>
  kinds.length === 1 && isStructureChangeKind(kinds[0]);

/**
 * Whether the structure edits, if there are any, are together exactly one
 * change from the closed list.
 */
export const hasOnlyListedStructure = (
  originalText: string,
  edits: readonly SyntaxEdit[],
  readAssumption?: AssumptionSource,
): boolean => {
  const structureEdits = edits.filter(isStructureEdit);
  const kind = structureEdits[0]?.kinds[0];
  if (!isStructureChangeKind(kind)) return true;

  const expected = EXPECTED_EDITS[kind](readOutline(originalText, readAssumption));

  return (
    expected !== null &&
    expected.length === structureEdits.length &&
    expected.every((wanted, index) => {
      const edit = structureEdits[index];
      return (
        edit?.kinds[0] === kind &&
        edit.startOffset === wanted.startOffset &&
        edit.endOffset === wanted.endOffset &&
        edit.replacement === wanted.replacement
      );
    }) &&
    edits.every(
      (edit) =>
        isStructureEdit(edit) || edit.kinds.every((name) => COMPANIONS.has(name)),
    )
  );
};
