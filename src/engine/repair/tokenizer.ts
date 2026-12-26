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

export const tokenizeRepairInput = (input: string): readonly RepairToken[] => [
  ...iterateRepairTokens(input),
];

/**
 * The same tokens, one at a time. A large input has millions of them, so the
 * repair never holds them all in one list.
 */
export function* iterateRepairTokens(input: string): Generator<RepairToken, void> {
  let offset = 0;
  let dataOrder = 0;

  while (offset < input.length) {
    const char = input[offset];

    if (char === undefined) {
      break;
    }

    if (WHITESPACE_CHARS.has(char)) {
      offset += 1;
      continue;
    }

    if (JSON_SYNTAX_CHARS.has(char)) {
      yield createSyntaxToken(char, offset, offset + 1);
      offset += 1;
      continue;
    }

    if (char === '"' || char === "'") {
      const stringToken = readStringToken(input, offset, char, dataOrder);
      yield createSyntaxToken(char, offset, offset + 1);
      yield stringToken.token;

      if (stringToken.hasClosingDelimiter) {
        yield createSyntaxToken(char, stringToken.endOffset - 1, stringToken.endOffset);
      }

      dataOrder += 1;
      offset = stringToken.endOffset;
      continue;
    }

    const wordToken = readWordToken(input, offset, dataOrder);
    yield wordToken;
    dataOrder += 1;
    offset = wordToken.endOffset;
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
  delimiter: "'" | '"',
  order: number,
): {
  readonly endOffset: number;
  readonly hasClosingDelimiter: boolean;
  readonly token: RepairDataToken;
} => {
  let offset = quote + 1;
  let isEscaped = false;

  while (offset < input.length) {
    const char = input[offset];

    if (char === undefined) {
      break;
    }

    if (isEscaped) {
      isEscaped = false;
      offset += 1;
      continue;
    }

    if (char === "\\") {
      isEscaped = true;
      offset += 1;
      continue;
    }

    if (char === delimiter) {
      const source = input.slice(quote + 1, offset);

      return {
        endOffset: offset + 1,
        hasClosingDelimiter: true,
        token: {
          decodedValue: decodeStringSource(source),
          endOffset: offset,
          kind: "string",
          order,
          source,
          startOffset: quote + 1,
        },
      };
    }

    offset += 1;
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

const decodeStringSource = (source: string): string => {
  // Only an escape changes the text, and most strings have none.
  if (!source.includes("\\")) {
    return source;
  }

  try {
    return JSON.parse(`"${source}"`) as string;
  } catch {
    return source;
  }
};

const readWordToken = (
  input: string,
  offset: number,
  order: number,
): RepairDataToken => {
  // A whole run is one word, so "01" or "truefalse" never splits into data.
  WORD_PATTERN.lastIndex = offset;
  let wordEnd = offset;

  while (WORD_PATTERN.test(input)) {
    wordEnd = WORD_PATTERN.lastIndex;
  }

  const word = input.slice(offset, wordEnd);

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
