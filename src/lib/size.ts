/**
 * Input size constants and helpers for enforcing the 10 MB limit (PRD §6.2,
 * §15). All size checks use encoded UTF-8 byte counts via TextEncoder, not
 * string .length, so multi-byte characters are measured correctly.
 */

// 10 MB input limit (10 * 1024 * 1024 bytes).
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;

/**
 * User-facing message for the file-upload path when a file exceeds the
 * 10 MB limit (PRD §6.2).
 */
export const FILE_SIZE_LIMIT_MESSAGE =
  "Files larger than 10 MB are not supported. Reduce the file size and try again.";

/**
 * User-facing message for the paste/typed-input path when input exceeds the
 * 10 MB limit (PRD §6.2). Worded for an editing user rather than a file upload.
 */
export const INPUT_SIZE_LIMIT_MESSAGE =
  "Input larger than 10 MB is not supported. Reduce the size and try again.";

/**
 * Returns the encoded UTF-8 byte size of a string.
 * Uses TextEncoder so multi-byte characters are counted correctly.
 */
export function getEncodedByteSize(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Returns true when the encoded UTF-8 byte size of `text` is within the
 * 10 MB limit (i.e. ≤ MAX_INPUT_BYTES).
 */
export function isWithinSizeLimit(text: string): boolean {
  return getEncodedByteSize(text) <= MAX_INPUT_BYTES;
}

/**
 * Returns true when the encoded UTF-8 byte size of `text` exceeds the
 * 10 MB limit (i.e. > MAX_INPUT_BYTES). Complement of isWithinSizeLimit.
 */
export function exceedsSizeLimit(text: string): boolean {
  // One UTF-16 unit is 1 to 3 UTF-8 bytes, so most text needs no encoding.
  if (text.length * 3 <= MAX_INPUT_BYTES) return false;
  if (text.length > MAX_INPUT_BYTES) return true;
  if (text === knownWithinLimit) return false;
  return getEncodedByteSize(text) > MAX_INPUT_BYTES;
}

// The editor counts the size edit by edit. Telling it here spares every later
// check of the same text a full encode.
let knownWithinLimit = "";

export function noteWithinSizeLimit(text: string): void {
  knownWithinLimit = text;
}

/**
 * UTF-8 size of a piece of text, never too small. It is exact except for
 * surrogates (each counted as 3, a pair takes 4), so counts of separate pieces
 * can be added and subtracted even when a piece ends inside a pair.
 */
export function getByteSizeBound(piece: string): number {
  let bytes = piece.length;
  for (let index = 0; index < piece.length; index += 1) {
    const unit = piece.charCodeAt(index);
    if (unit > 0x7f) bytes += unit > 0x7ff ? 2 : 1;
  }
  return bytes;
}
