/** The data of a text, as the verifier reads it, and when it counts as equal. */
import type { SourcePiece } from "./sourceReader";
import { createSourceReader, isStructureChar } from "./sourceReader";

export interface DataFingerprintToken {
  readonly kind: SourcePiece["kind"];
  /** As written. The quotes around a text are not part of it. */
  readonly source: string;
}

export interface DataFingerprint {
  readonly tokens: readonly DataFingerprintToken[];
}

export const fingerprintPiece = (
  text: string,
  { endOffset, kind, startOffset }: SourcePiece,
): DataFingerprintToken => ({
  kind,
  source:
    kind === "string"
      ? text.slice(startOffset + 1, endOffset - 1)
      : text.slice(startOffset, endOffset),
});

/** The same kind and the same source also mean the same decoded value. */
export const isSameData = (
  first: DataFingerprintToken,
  second: DataFingerprintToken,
): boolean => first.kind === second.kind && first.source === second.source;

/** `isSameData` for two pieces, without a copy of what they hold. */
export const isSamePiece = (
  firstText: string,
  first: SourcePiece,
  secondText: string,
  second: SourcePiece,
): boolean => {
  const length = first.endOffset - first.startOffset;
  /** The quotes around a text are not part of it. */
  const edge = first.kind === "string" ? 1 : 0;
  if (first.kind !== second.kind) return false;
  if (second.endOffset - second.startOffset !== length) return false;
  for (let index = edge; index < length - edge; index += 1) {
    const code = firstText.charCodeAt(first.startOffset + index);
    if (code !== secondText.charCodeAt(second.startOffset + index)) return false;
  }
  return true;
};

const END = -1;
const INVALID = -2;
const ESCAPED: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["\\", "\\"],
  ["/", "/"],
  ["b", "\b"],
  ["f", "\f"],
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
]);

/**
 * Gives the characters that a text means, one code at a time. `\'` is known only
 * between single quotes, and a raw line break is not known at all.
 */
const createTextDecoder = (
  text: string,
  { endOffset, startOffset }: SourcePiece,
): (() => number) => {
  const isSingleQuoted = text.charAt(startOffset) === "'";
  const end = endOffset - 1;
  let at = startOffset + 1;

  return () => {
    if (at >= end) return at === end ? END : INVALID;
    const char = text.charAt(at);
    at += 1;
    if (char === "\n" || char === "\r") return INVALID;
    if (char !== "\\") return char.charCodeAt(0);

    const name = text.charAt(at);
    at += 1;
    if (name === "u") {
      const digits = text.slice(at, at + 4);
      at += 4;
      return /^[0-9a-fA-F]{4}$/u.test(digits) ? Number.parseInt(digits, 16) : INVALID;
    }
    if (name === "'" && isSingleQuoted) return name.charCodeAt(0);
    return ESCAPED.get(name)?.charCodeAt(0) ?? INVALID;
  };
};

/**
 * Whether two texts mean the same characters, however each writes them. It reads
 * both side by side and holds neither.
 */
export const isSameText = (
  firstText: string,
  first: SourcePiece,
  secondText: string,
  second: SourcePiece,
): boolean => {
  if (first.kind !== "string" || second.kind !== "string") return false;
  const readFirst = createTextDecoder(firstText, first);
  const readSecond = createTextDecoder(secondText, second);

  for (;;) {
    const code = readFirst();
    if (code === INVALID || code !== readSecond()) return false;
    if (code === END) return true;
  }
};

/** Whether two strict JSON texts hold the same data in the same structure. */
export const isSameDocument = (firstText: string, secondText: string): boolean => {
  const readFirst = createSourceReader(firstText);
  const readSecond = createSourceReader(secondText);

  for (;;) {
    const first = readFirst();
    const second = readSecond();
    if (first === null || second === null) return first === second;
    const isSame =
      first.kind === "string"
        ? isSameText(firstText, first, secondText, second)
        : isSamePiece(firstText, first, secondText, second);
    if (!isSame) return false;
  }
};

export const createDataFingerprint = (input: string): DataFingerprint => {
  const readPiece = createSourceReader(input);
  const tokens: DataFingerprintToken[] = [];

  for (let piece = readPiece(); piece !== null; piece = readPiece()) {
    if (!isStructureChar(piece.kind)) tokens.push(fingerprintPiece(input, piece));
  }

  return { tokens };
};

export const fingerprintsEqual = (
  first: DataFingerprint,
  second: DataFingerprint,
): boolean =>
  first.tokens.length === second.tokens.length &&
  first.tokens.every((token, index) => {
    const other = second.tokens[index];
    return other !== undefined && isSameData(token, other);
  });
