import type { SourcePosition } from "../domain/diagnostics";

/** True at the last character of a line break: LF, CRLF or a lone CR. */
export const isLineBreakEnd = (text: string, index: number): boolean =>
  text[index] === "\n" || (text[index] === "\r" && text[index + 1] !== "\n");

/** Line and column of each offset, in one pass. Offsets must be ascending. */
export const positionsAt = (
  text: string,
  offsets: readonly number[],
): SourcePosition[] => {
  let line = 1;
  let lineStart = 0;
  let index = 0;
  return offsets.map((offset) => {
    for (; index < offset; index += 1) {
      if (isLineBreakEnd(text, index)) {
        line += 1;
        lineStart = index + 1;
      }
    }
    return { offset, line, column: offset - lineStart + 1 };
  });
};
