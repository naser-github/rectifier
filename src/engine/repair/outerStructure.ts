/**
 * Finds what an input lacks around all of its values: the list around several
 * documents, or the braces around properties. It reads only where the values outside
 * every container start and end. Whether each of them can be repaired is for the search
 * that follows, and whether the result is right is for the verifier.
 *
 * Two clear forms may be offered: complete objects and lists that each start on a new
 * line, and properties of which the first has a name in quotes and a colon. Any other
 * row of values or properties is refused, not ignored: the input can have that meaning,
 * so no other one is the only one.
 */
import type { RepairAssumptionKind, SyntaxEdit } from "../../domain/repair";
import { BYTE_ORDER_MARK, findCodeFence, NON_BREAKING_SPACE } from "./looseForms";
import { createMarkReader, endOfString, isQuoteMark } from "./textBounds";
import { endsInTextBefore, firstInText } from "./textEdges";
import { endOfWord } from "./tokenizer";

export type OuterStructureKind = Extract<
  RepairAssumptionKind,
  "documents-to-array" | "missing-outer-braces"
>;

export interface OuterStructure {
  readonly kind: OuterStructureKind;
  /** The start of the first value or name, and the end of the last value. */
  readonly startOffset: number;
  readonly endOffset: number;
  /** The end of each document that has no separator behind it. */
  readonly commas: readonly number[];
  readonly isRefused: boolean;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

type Last = "colon" | "opener" | "separator" | "start" | "value";
/** What was read last, and what stands outside every container so far. */
interface Seen {
  last: Last;
  lastEnd: number;
  gap: Gap;
  /** Items on lines of their own are the items of one list, also without a comma. */
  isOnFirstLine: boolean;
  /** Behind the last token. */
  hasLineBreak: boolean;
  /** The value read last is the name of a property, so its value must follow. */
  isName: boolean;
  values: number;
  containers: number;
  startOffset: number;
  isEachOnNewLine: boolean;
  hasSeparators: boolean;
  /** The end of the value in front of a semicolon that nothing follows yet. */
  endBeforeSemicolon: number | null;
  hasColon: boolean;
  /** The first token is a text, and the second one is its colon. */
  isFirstNamed: boolean;
  /** Only a colon behind it makes it a name, as it lacks its comma. */
  possibleName: Range | null;
}

/** What stands between two tokens. A value may be missing at a non-breaking space. */
type Gap = "same-line" | "new-line" | "unclear";

const LIST = 0;
const OBJECT = 1;

const isQuote = (char: string): boolean =>
  char === '"' || char === "'" || isQuoteMark(char);

/**
 * Null when the input is one value, or a text and one more value, or unreadable. It is
 * "in-doubt" when it seems to be one value, but its first line may as well be a
 * document that lacks its closer, as in `[1,2<line break>[3,4]`. The next line must
 * start with a bracket of the same kind.
 */
export const findOuterStructure = (
  input: string,
): OuterStructure | "in-doubt" | null => {
  const endOfMarked = createMarkReader(input);
  const fence = findCodeFence(input);
  const open: (typeof LIST | typeof OBJECT)[] = [];
  let openObjects = 0;
  /** How many closers the input lacks, and the least that a next document needs. */
  let missingClosers = 0;
  let closersBeforeDocument = Infinity;

  const commas: number[] = [];
  const names: Range[] = [];
  const seen: Seen = {
    containers: 0,
    endBeforeSemicolon: null,
    gap: "same-line",
    hasColon: false,
    hasLineBreak: false,
    hasSeparators: false,
    isEachOnNewLine: true,
    isFirstNamed: false,
    isName: false,
    isOnFirstLine: true,
    last: "start",
    lastEnd: 0,
    possibleName: null,
    startOffset: 0,
    values: 0,
  };

  const endToken = (kind: Last, end: number): void => {
    if (seen.hasLineBreak && seen.last !== "start") seen.isOnFirstLine = false;
    seen.hasLineBreak = false;
    seen.last = kind;
    seen.lastEnd = end;
    seen.gap = "same-line";
  };
  const passSemicolon = (): void => {
    if (seen.endBeforeSemicolon !== null) seen.hasSeparators = true;
    seen.endBeforeSemicolon = null;
  };
  const startValue = (start: number, isContainer: boolean): void => {
    passSemicolon();
    if (seen.values === 0) seen.startOffset = start;
    else if (seen.last === "value" && !seen.hasColon) {
      commas.push(seen.lastEnd);
      if (seen.gap !== "new-line") seen.isEachOnNewLine = false;
    }
    seen.values += 1;
    if (isContainer) seen.containers += 1;
  };
  const takeScalar = (start: number, end: number): void => {
    if (seen.last === "start" || (seen.last === "separator" && seen.hasColon)) {
      names.push({ end, start });
      seen.possibleName = null;
    } else seen.possibleName = seen.last === "value" ? { end, start } : null;
    startValue(start, false);
  };
  const takeColon = (char: string): void => {
    passSemicolon();
    if (!seen.hasColon) {
      seen.isFirstNamed =
        char === ":" && seen.values === 1 && isQuote(input.charAt(seen.startOffset));
    }
    seen.hasColon = true;
    if (seen.possibleName !== null) names.push(seen.possibleName);
    seen.possibleName = null;
  };
  const takeSeparator = (char: string): void => {
    passSemicolon();
    if (char === ";" && seen.last === "value") seen.endBeforeSemicolon = seen.lastEnd;
    else seen.hasSeparators = true;
  };

  let offset = input.startsWith(BYTE_ORDER_MARK) ? 1 : 0;
  while (offset < input.length) {
    if (offset === fence.openStart || offset === fence.closeStart) {
      offset = offset === fence.openStart ? fence.openEnd : fence.closeEnd;
      continue;
    }
    const char = input.charAt(offset);
    const isOutside = open.length === 0;

    switch (char) {
      case " ":
      case "\t":
        offset += 1;
        break;
      case "\n":
      case "\r":
        if (seen.gap === "same-line") seen.gap = "new-line";
        seen.hasLineBreak = true;
        offset += 1;
        break;
      case NON_BREAKING_SPACE:
        seen.gap = "unclear";
        offset += 1;
        break;
      case "{":
      case "[": {
        const kind = char === "{" ? OBJECT : LIST;
        if (isOutside) startValue(offset, true);
        else if (
          seen.isOnFirstLine &&
          seen.last === "value" &&
          !seen.isName &&
          seen.gap === "new-line" &&
          kind === open[0]
        ) {
          closersBeforeDocument = Math.min(closersBeforeDocument, open.length);
        }
        open.push(kind);
        openObjects += kind;
        missingClosers += 1;
        offset += 1;
        endToken("opener", offset);
        break;
      }
      case "}":
      case "]": {
        const kind = char === "}" ? OBJECT : LIST;
        const isOpen = kind === OBJECT ? openObjects > 0 : openObjects < open.length;
        if (!isOpen) return null;
        // Also closes the inner containers that lack their own closer.
        for (let inner = open.pop(); inner !== undefined; inner = open.pop()) {
          openObjects -= inner;
          if (inner === kind) break;
        }
        missingClosers -= 1;
        seen.isName = false;
        offset += 1;
        endToken("value", offset);
        break;
      }
      case ",":
      case ";":
        if (isOutside) takeSeparator(char);
        offset += 1;
        endToken("separator", offset);
        break;
      case ":":
      case "=":
        if (isOutside) takeColon(char);
        offset += input.startsWith("=>", offset) ? 2 : 1;
        endToken("colon", offset);
        break;
      default: {
        const start = offset;
        if (char === '"' || char === "'") {
          offset = endOfString(input, start) ?? start;
        } else if (isQuoteMark(char)) {
          const end = endOfMarked(start);
          // Alone it opens no text.
          offset = end === start + 1 ? start : end;
        } else offset = isOutside ? endOfWord(input, start) : start + 1;
        if (offset === start) return null;
        if (isOutside) takeScalar(start, offset);
        // One character of a longer word stands behind a value.
        if (seen.last !== "value" || seen.lastEnd !== start) {
          seen.isName =
            open.at(-1) === OBJECT &&
            (seen.last === "opener" || seen.last === "separator");
        }
        endToken("value", offset);
      }
    }
  }

  const isEnded =
    open.length === 0 && (seen.last === "value" || seen.endBeforeSemicolon !== null);
  const range = {
    endOffset: seen.endBeforeSemicolon ?? seen.lastEnd,
    startOffset: seen.startOffset,
  };

  if (seen.hasColon) {
    return {
      ...range,
      commas: [],
      isRefused:
        !seen.isFirstNamed ||
        !isEnded ||
        // The braces may stand in the texts.
        firstInText(input, range.startOffset) === "{" ||
        endsInTextBefore(input, range.endOffset, "}") ||
        hasRepeatedName(input, names),
      kind: "missing-outer-braces",
    };
  }
  if (seen.values < 2) {
    return seen.values > 0 && closersBeforeDocument <= missingClosers
      ? "in-doubt"
      : null;
  }
  // A pair such as `"a" 1` has its own two choices.
  const isPair =
    seen.values === 2 &&
    seen.containers === 0 &&
    !seen.hasSeparators &&
    isQuote(input.charAt(seen.startOffset));
  if (isPair) return null;

  return {
    ...range,
    commas,
    isRefused:
      seen.containers < seen.values ||
      seen.hasSeparators ||
      !seen.isEachOnNewLine ||
      !isEnded ||
      endsInTextBefore(input, range.endOffset, "]"),
    kind: "documents-to-array",
  };
};

/** What a repair writes around and between the values, in the order of the text. */
export const writeOuterStructure = ({
  commas,
  endOffset,
  kind,
  startOffset,
}: OuterStructure): readonly SyntaxEdit[] => {
  // One list for all: there can be a million documents.
  const kinds = [kind];
  const insert = (offset: number, replacement: string): SyntaxEdit => ({
    endOffset: offset,
    kinds,
    replacement,
    startOffset: offset,
    type: "insert",
  });
  const isList = kind === "documents-to-array";
  return [
    insert(startOffset, isList ? "[" : "{"),
    ...commas.map((offset) => insert(offset, ",")),
    insert(endOffset, isList ? "]" : "}"),
  ];
};

/**
 * Whether two of the names mean the same text. In `"id":1,"x":2,"id":3` a second object
 * may start, so nothing says that all of them belong to one.
 */
const hasRepeatedName = (input: string, names: readonly Range[]): boolean => {
  const seen = new Set<string>();
  for (const { end, start } of names) {
    const isBare = !isQuote(input.charAt(start));
    const source = isBare ? input.slice(start, end) : input.slice(start + 1, end - 1);
    const name = source.includes("\\") ? decode(source) : source;
    if (seen.has(name)) return true;
    seen.add(name);
  }
  return false;
};

/** What stands between the quotes of a text of any kind. */
const decode = (source: string): string => {
  const written = source.replace(/\\[^]|["\p{Cc}]/gu, (found) => {
    if (found === "\\'") return "'";
    return found.startsWith("\\") ? found : JSON.stringify(found).slice(1, -1);
  });
  try {
    return JSON.parse(`"${written}"`) as string;
  } catch {
    // An unknown escape, which no repair takes.
    return source;
  }
};
