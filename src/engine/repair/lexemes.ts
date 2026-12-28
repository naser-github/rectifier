/**
 * The lexemes of an input, packed. A 10 MB list of zeros has ten million of
 * them, and one object for each needs 700 MB. Here a lexeme takes nine bytes:
 * its start, its end, and one byte for the rest.
 */

import type { OuterPart } from "./looseForms";

/** "=" also stands for "=>". A fix writes ":" or "," for them. */
export type LexemeKind = "{" | "}" | "[" | "]" | ":" | "," | "=" | ";" | "value";

export type LexemeProblem =
  | "bad-character"
  | "bad-number"
  | "bad-string"
  | "bad-word"
  /** A raw tab or other control character. A repair takes it. */
  | "control-character"
  /** A quote inside the text can also be the end of a text. */
  | "inner-quote"
  /** A curly quote or a backtick. */
  | "other-quote"
  /** A string that runs into the next lines, where its quote is likely missing. */
  | "missing-line-quote"
  /** undefined, NaN or Infinity. */
  | "no-such-word"
  /** `.5` or `+1`. A repair takes it. */
  | "number-form"
  /** True, False or None. */
  | "python-word"
  /**
   * A text whose end is assumed, with a colon or equals sign in it. It may be a whole
   * property, so it is in doubt wherever a property could stand.
   */
  | "unclear-text"
  | "unclosed-string"
  /** With its colon behind it. A repair takes it in the place of a name only. */
  | "unquoted-name";

export interface Lexeme {
  readonly kind: LexemeKind;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly isString: boolean;
  readonly isSingleQuoted: boolean;
  /**
   * Those that no repair takes are only set when reading for diagnostics, which
   * goes past broken values.
   */
  readonly problem: LexemeProblem | undefined;
  /** The end of this value is a guess, so nothing after it is certain. */
  readonly isEndUnknown: boolean;
}

export interface LexemeList {
  readonly length: number;
  /**
   * Undefined outside the list, also for -1. The object is made for this call,
   * so do not keep many of them.
   */
  readonly get: (index: number) => Lexeme | undefined;
  readonly kindAt: (index: number) => LexemeKind | undefined;
  /** What stands between the lexemes and is not normal space. Often empty. */
  readonly outerParts: readonly OuterPart[];
}

export interface LexemeStore extends LexemeList {
  readonly add: (lexeme: Lexeme) => void;
  readonly outerParts: OuterPart[];
  readonly replaceLast: (lexeme: Lexeme) => void;
}

// The byte: the place in this list in the low five bits, then three flags.
// Only a value can have a problem, so one number says both.
const CONTENTS: readonly {
  readonly kind: LexemeKind;
  readonly problem?: LexemeProblem;
}[] = [
  { kind: "value" },
  { kind: "{" },
  { kind: "}" },
  { kind: "[" },
  { kind: "]" },
  { kind: ":" },
  { kind: "," },
  { kind: "=" },
  { kind: ";" },
  { kind: "value", problem: "bad-character" },
  { kind: "value", problem: "bad-number" },
  { kind: "value", problem: "bad-string" },
  { kind: "value", problem: "bad-word" },
  { kind: "value", problem: "control-character" },
  { kind: "value", problem: "inner-quote" },
  { kind: "value", problem: "other-quote" },
  { kind: "value", problem: "missing-line-quote" },
  { kind: "value", problem: "no-such-word" },
  { kind: "value", problem: "python-word" },
  { kind: "value", problem: "unclosed-string" },
  { kind: "value", problem: "number-form" },
  { kind: "value", problem: "unquoted-name" },
  { kind: "value", problem: "unclear-text" },
];
const CONTENT_BITS = 0b0001_1111;
const STRING_BIT = 0b0010_0000;
const SINGLE_QUOTED_BIT = 0b0100_0000;
const END_UNKNOWN_BIT = 0b1000_0000;

const CONTENT_CODES: ReadonlyMap<LexemeKind | LexemeProblem, number> = new Map(
  CONTENTS.map(({ kind, problem }, code) => [problem ?? kind, code]),
);

const toByte = (lexeme: Lexeme): number => {
  const code = CONTENT_CODES.get(lexeme.problem ?? lexeme.kind);
  if (code === undefined) throw new Error("This lexeme has no code.");
  return (
    code |
    (lexeme.isString ? STRING_BIT : 0) |
    (lexeme.isSingleQuoted ? SINGLE_QUOTED_BIT : 0) |
    (lexeme.isEndUnknown ? END_UNKNOWN_BIT : 0)
  );
};

interface Block {
  readonly starts: Uint32Array;
  readonly ends: Uint32Array;
  readonly bytes: Uint8Array;
}

const BLOCK_BITS = 16;
const BLOCK_SIZE = 1 << BLOCK_BITS;

/**
 * `capacity` is the length of the input: a lexeme has at least one character.
 * The list grows by one block at a time. So nothing is copied, and an input
 * with a few long texts takes little memory.
 */
export const createLexemeStore = (capacity: number): LexemeStore => {
  const blockSize = Math.min(BLOCK_SIZE, capacity);
  const blocks: Block[] = [];
  let length = 0;

  const write = (index: number, lexeme: Lexeme): void => {
    // A typed array ignores a write outside it, and the lexeme would be lost.
    if (index < 0 || index >= capacity) throw new Error("No room for this lexeme.");
    const slot = index % BLOCK_SIZE;
    let block = blocks[index >>> BLOCK_BITS];
    if (block === undefined) {
      block = {
        bytes: new Uint8Array(blockSize),
        ends: new Uint32Array(blockSize),
        starts: new Uint32Array(blockSize),
      };
      blocks.push(block);
    }
    block.starts[slot] = lexeme.startOffset;
    block.ends[slot] = lexeme.endOffset;
    block.bytes[slot] = toByte(lexeme);
  };

  const blockOf = (index: number): Block | undefined =>
    index < 0 || index >= length ? undefined : blocks[index >>> BLOCK_BITS];

  return {
    add: (lexeme) => {
      write(length, lexeme);
      length += 1;
    },
    get: (index) => {
      const block = blockOf(index);
      const slot = index % BLOCK_SIZE;
      const startOffset = block?.starts[slot];
      const endOffset = block?.ends[slot];
      const byte = block?.bytes[slot];
      if (startOffset === undefined || endOffset === undefined || byte === undefined) {
        return undefined;
      }
      const content = CONTENTS[byte & CONTENT_BITS];
      if (content === undefined) return undefined;
      return {
        endOffset,
        isEndUnknown: (byte & END_UNKNOWN_BIT) !== 0,
        isSingleQuoted: (byte & SINGLE_QUOTED_BIT) !== 0,
        isString: (byte & STRING_BIT) !== 0,
        kind: content.kind,
        problem: content.problem,
        startOffset,
      };
    },
    kindAt: (index) => {
      const byte = blockOf(index)?.bytes[index % BLOCK_SIZE];
      return byte === undefined ? undefined : CONTENTS[byte & CONTENT_BITS]?.kind;
    },
    get length() {
      return length;
    },
    outerParts: [],
    replaceLast: (lexeme) => {
      write(length - 1, lexeme);
    },
  };
};
