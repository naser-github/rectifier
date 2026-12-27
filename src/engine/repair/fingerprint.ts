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
