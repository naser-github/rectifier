import { CODE_FENCE, findCodeFence } from "./looseForms";
import {
  createMarkReader,
  endOfComment,
  endOfString,
  isCommentStart,
  isQuoteMark,
} from "./textBounds";

/**
 * "invalid" is a malformed number, word or unterminated string. "unknown" is a
 * character that JSON has no use for. Both are protected like data.
 */
export type RepairDataTokenKind =
  | "boolean"
  | "invalid"
  | "null"
  | "number"
  | "string"
  | "unknown";

export interface RepairSyntaxToken {
  readonly endOffset: number;
  readonly kind: "syntax";
  readonly source: string;
  readonly startOffset: number;
}

export interface RepairDataToken {
  readonly decodedValue: boolean | null | number | string;
  readonly endOffset: number;
  readonly kind: RepairDataTokenKind;
  readonly order: number;
  readonly source: string;
  readonly startOffset: number;
}

export type RepairToken = RepairDataToken | RepairSyntaxToken;

const JSON_SYNTAX_CHARS = new Set(["{", "}", "[", "]", ":", ","]);
// Only the four characters that JSON calls whitespace.
const WHITESPACE_CHARS = new Set([" ", "\t", "\n", "\r"]);
// Matched in pieces: one match of millions of astral letters overflows the stack.
const WORD_PATTERN = /[\p{L}\p{M}\p{N}_$+\-.]{1,65536}/uy;
const NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u;

export const isPlainValue = (word: string): boolean =>
  word === "true" || word === "false" || word === "null" || NUMBER_PATTERN.test(word);

/** The tokens of an input, one at a time, for one reader. */
export interface RepairTokens extends Iterable<RepairToken> {
  /** Where the next token is looked for. Only correct between two whole values. */
  readonly offset: () => number;
  /** Goes on at a later offset, for a reader that took the tokens up to there itself. */
  readonly skipTo: (offset: number) => void;
}

export const tokenizeRepairInput = (input: string): readonly RepairToken[] => [
  ...iterateRepairTokens(input),
];

/** Reports the place of a comment, and whether it has its end. */
export type ReportComment = (
  startOffset: number,
  endOffset: number,
  isClosed: boolean,
) => void;

/**
 * The same tokens, one at a time. A large input has millions of them, so the
 * repair never holds them all in one list.
 *
 * The two lines of a code fence are one unknown token each, with their line break.
 *
 * With `onComment` it steps over comments. Without it they are unknown characters,
 * because a safe repair never takes one out.
 */
export const iterateRepairTokens = (
  input: string,
  onComment?: ReportComment,
): RepairTokens => {
  const cursor = { offset: 0 };
  const tokens = readTokens(input, cursor, onComment);
  return {
    offset: () => cursor.offset,
    skipTo: (offset) => {
      cursor.offset = offset;
    },
    [Symbol.iterator]: () => tokens,
  };
};

/** Moves the cursor before it gives the last token of a value, never after. */
function* readTokens(
  input: string,
  cursor: { offset: number },
  onComment: ReportComment | undefined,
): Generator<RepairToken, void> {
  const endOfMarked = createMarkReader(input);
  const fence = findCodeFence(input);
  let dataOrder = 0;

  while (cursor.offset < input.length) {
    const { offset } = cursor;
    const char = input[offset];

    if (char === undefined) {
      break;
    }

    if (offset === fence.openStart || offset === fence.closeStart) {
      const end = offset === fence.openStart ? fence.openEnd : fence.closeEnd;
      const source = input.slice(offset, end);
      cursor.offset = end;
      yield createDataToken("unknown", source, input, offset, end, dataOrder);
      dataOrder += 1;
      continue;
    }

    if (WHITESPACE_CHARS.has(char)) {
      cursor.offset += 1;
      continue;
    }

    if (JSON_SYNTAX_CHARS.has(char)) {
      cursor.offset += 1;
      yield createSyntaxToken(char, offset, offset + 1);
      continue;
    }

    if (char === '"' || char === "'") {
      const stringToken = readStringToken(input, offset, dataOrder);
      cursor.offset = stringToken.endOffset;
      yield createSyntaxToken(char, offset, offset + 1);
      yield stringToken.token;

      if (stringToken.hasClosingDelimiter) {
        yield createSyntaxToken(char, stringToken.endOffset - 1, stringToken.endOffset);
      }

      dataOrder += 1;
      continue;
    }

    if (onComment !== undefined) {
      if (isCommentStart(input, offset)) {
        const end = endOfComment(input, offset);
        const isBlock = input.startsWith("/*", offset);
        onComment(
          offset,
          end,
          !isBlock || (end - offset >= 4 && input.startsWith("*/", end - 2)),
        );
        cursor.offset = end;
        continue;
      }
    }

    if (char === ";" || char === "=") {
      const source = input.startsWith("=>", offset) ? "=>" : char;
      cursor.offset += source.length;
      yield createSyntaxToken(source, offset, offset + source.length);
      continue;
    }

    if (isQuoteMark(char)) {
      const end = endOfMarked(offset);
      const source = input.slice(offset, end);
      cursor.offset = end;

      if (source.length === 1 || source === CODE_FENCE) {
        yield createDataToken("unknown", source, input, offset, end, dataOrder);
      } else {
        const content = source.slice(1, -1);
        yield createSyntaxToken(char, offset, offset + 1);
        yield createDataToken("string", content, input, offset + 1, end - 1, dataOrder);
        yield createSyntaxToken(source.slice(-1), end - 1, end);
      }

      dataOrder += 1;
      continue;
    }

    const wordToken = readWordToken(input, offset, dataOrder);
    cursor.offset = wordToken.endOffset;
    yield wordToken;
    dataOrder += 1;
  }
}

const createSyntaxToken = (
  source: string,
  startOffset: number,
  endOffset: number,
): RepairSyntaxToken => ({
  endOffset,
  kind: "syntax",
  source,
  startOffset,
});

const readStringToken = (
  input: string,
  quote: number,
  order: number,
): {
  readonly endOffset: number;
  readonly hasClosingDelimiter: boolean;
  readonly token: RepairDataToken;
} => {
  const end = endOfString(input, quote);

  if (end !== null) {
    const source = input.slice(quote + 1, end - 1);

    return {
      endOffset: end,
      hasClosingDelimiter: true,
      token: {
        decodedValue: decodeStringSource(source),
        endOffset: end - 1,
        kind: "string",
        order,
        source,
        startOffset: quote + 1,
      },
    };
  }

  const source = input.slice(quote + 1);

  return {
    endOffset: input.length,
    hasClosingDelimiter: false,
    token: {
      decodedValue: source,
      endOffset: input.length,
      kind: "invalid",
      order,
      source,
      startOffset: quote + 1,
    },
  };
};

/** `\'` behind an even number of backslashes: an escape that JSON does not know. */
const ESCAPED_SINGLE_QUOTE = /(?<!\\)(?:\\\\)*\\'/u;

const decodeStringSource = (source: string): string => {
  // Only an escape changes the text, and most strings have none.
  if (!source.includes("\\")) {
    return source;
  }
  // `JSON.parse` would throw for it, which is slow in hundreds of thousands of texts.
  if (ESCAPED_SINGLE_QUOTE.test(source)) {
    return source;
  }

  try {
    return JSON.parse(`"${source}"`) as string;
  } catch {
    return source;
  }
};

/** A whole run is one word, so "01" or "truefalse" never splits into data. */
export const endOfWord = (input: string, offset: number): number => {
  WORD_PATTERN.lastIndex = offset;
  let wordEnd = offset;

  while (WORD_PATTERN.test(input)) {
    wordEnd = WORD_PATTERN.lastIndex;
  }
  return wordEnd;
};

const readWordToken = (
  input: string,
  offset: number,
  order: number,
): RepairDataToken => {
  const word = input.slice(offset, endOfWord(input, offset));

  if (word === "") {
    const char = String.fromCodePoint(input.codePointAt(offset) ?? 0);
    const endOffset = offset + char.length;

    return createDataToken("unknown", char, input, offset, endOffset, order);
  }

  const endOffset = offset + word.length;

  if (word === "true" || word === "false") {
    const value = word === "true";

    return createDataToken("boolean", value, input, offset, endOffset, order);
  }

  if (word === "null") {
    return createDataToken("null", null, input, offset, endOffset, order);
  }

  if (NUMBER_PATTERN.test(word)) {
    return createDataToken("number", Number(word), input, offset, endOffset, order);
  }

  return createDataToken("invalid", word, input, offset, endOffset, order);
};

const createDataToken = (
  kind: RepairDataTokenKind,
  decodedValue: RepairDataToken["decodedValue"],
  input: string,
  startOffset: number,
  endOffset: number,
  order: number,
): RepairDataToken => ({
  decodedValue,
  endOffset,
  kind,
  order,
  source: input.slice(startOffset, endOffset),
  startOffset,
});

export const hasMalformedToken = (tokens: readonly RepairToken[]): boolean =>
  tokens.some((token) => token.kind === "invalid" || token.kind === "unknown");
