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
  /**
   * Single parts of a lexeme, without an object for it: the grammar reads millions of
   * them. Outside the list there is no text, no problem, and an offset of -1.
   */
  readonly isStringAt: (index: number) => boolean;
  readonly problemAt: (index: number) => LexemeProblem | undefined;
  readonly startAt: (index: number) => number;
  readonly endAt: (index: number) => number;
  /**
   * The index behind the longest row that starts here of a plain number or word and
   * its comma, or the same index without one.
   */
  readonly endOfScalarItems: (index: number) => number;
  /**
   * From this index on, the next one of a text or of a value with a problem, or the
   * length. Numbers, words and structure between are JSON as they are.
   */
  readonly nextTextOrProblem: (index: number) => number;
  /** What stands between the lexemes and is not normal space. Often empty. */
  readonly outerParts: readonly OuterPart[];
}

export interface LexemeStore extends LexemeList {
  readonly add: (lexeme: Lexeme) => void;
  /** One of the characters `{}[]:,`, by its code. False for any other character. */
  readonly addStructure: (charCode: number, offset: number) => boolean;
  /** A text in double quotes, a number or a word of JSON, with no problem. */
  readonly addPlainValue: (
    startOffset: number,
    endOffset: number,
    isString: boolean,
  ) => void;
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

/** For each character of structure that JSON has, its byte. 0 for all others. */
const STRUCTURE_BYTES = new Uint8Array(128);
CONTENTS.forEach(({ kind }, code) => {
  if ("{}[]:,".includes(kind)) STRUCTURE_BYTES[kind.charCodeAt(0)] = code;
});
const PLAIN_VALUE_BYTE = CONTENT_CODES.get("value") ?? 0;
/** Behind it come the problems, and a flag makes any byte larger. */
const LAST_PLAIN_BYTE = CONTENT_CODES.get(";") ?? 0;
const COMMA_BYTE = CONTENT_CODES.get(",") ?? 0;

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
const SLOT_MASK = BLOCK_SIZE - 1;

/**
 * `capacity` is the length of the input: a lexeme has at least one character.
 * The list grows by one block at a time. So nothing is copied, and an input
 * with a few long texts takes little memory.
 */
export const createLexemeStore = (capacity: number): LexemeStore => {
  const blockSize = Math.min(BLOCK_SIZE, capacity);
  const blocks: Block[] = [];
  let length = 0;

  const write = (index: number, start: number, end: number, byte: number): void => {
    // A typed array ignores a write outside it, and the lexeme would be lost.
    if (index < 0 || index >= capacity) throw new Error("No room for this lexeme.");
    const slot = index & SLOT_MASK;
    let block = blocks[index >>> BLOCK_BITS];
    if (block === undefined) {
      block = {
        bytes: new Uint8Array(blockSize),
        ends: new Uint32Array(blockSize),
        starts: new Uint32Array(blockSize),
      };
      blocks.push(block);
    }
    block.starts[slot] = start;
    block.ends[slot] = end;
    block.bytes[slot] = byte;
  };

  const blockOf = (index: number): Block | undefined =>
    index < 0 || index >= length ? undefined : blocks[index >>> BLOCK_BITS];

  const contentAt = (index: number) => {
    const byte = blockOf(index)?.bytes[index & SLOT_MASK];
    return byte === undefined ? undefined : CONTENTS[byte & CONTENT_BITS];
  };

  return {
    add: (lexeme) => {
      write(length, lexeme.startOffset, lexeme.endOffset, toByte(lexeme));
      length += 1;
    },
    addPlainValue: (startOffset, endOffset, isString) => {
      const byte = PLAIN_VALUE_BYTE | (isString ? STRING_BIT : 0);
      write(length, startOffset, endOffset, byte);
      length += 1;
    },
    addStructure: (charCode, offset) => {
      const byte = STRUCTURE_BYTES[charCode] ?? 0;
      if (byte === 0) return false;
      write(length, offset, offset + 1, byte);
      length += 1;
      return true;
    },
    endAt: (index) => blockOf(index)?.ends[index & SLOT_MASK] ?? -1,
    endOfScalarItems: (start) => {
      let index = start;
      while (
        blockOf(index)?.bytes[index & SLOT_MASK] === PLAIN_VALUE_BYTE &&
        blockOf(index + 1)?.bytes[(index + 1) & SLOT_MASK] === COMMA_BYTE
      ) {
        index += 2;
      }
      return index;
    },
    get: (index) => {
      const block = blockOf(index);
      const slot = index & SLOT_MASK;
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
    isStringAt: (index) =>
      ((blockOf(index)?.bytes[index & SLOT_MASK] ?? 0) & STRING_BIT) !== 0,
    kindAt: (index) => contentAt(index)?.kind,
    get length() {
      return length;
    },
    nextTextOrProblem: (start) => {
      let index = start;
      while (
        index < length &&
        (blockOf(index)?.bytes[index & SLOT_MASK] ?? 0) <= LAST_PLAIN_BYTE
      ) {
        index += 1;
      }
      return index;
    },
    outerParts: [],
    problemAt: (index) => contentAt(index)?.problem,
    replaceLast: (lexeme) => {
      write(length - 1, lexeme.startOffset, lexeme.endOffset, toByte(lexeme));
    },
    startAt: (index) => blockOf(index)?.starts[index & SLOT_MASK] ?? -1,
  };
};
