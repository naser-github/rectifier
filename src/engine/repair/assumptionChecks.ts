/**
 * One check for each assumption that a likely repair may make. It belongs to the
 * verifier, so it reads the original with nothing that the search uses.
 *
 * The two assumptions about the whole input are checked in `outerAssumption.ts`.
 * Plain property words have a separate document check in `verifyPlainPropertyWords.ts`.
 *
 * To add an assumption: add its kind to `RepairAssumptionKind`, its check here, its
 * search to `likelyReadings.ts`, and its forged repairs to
 * `likelyVerifier.test.ts`. Until it has a check, every repair with it is rejected.
 */
import type { RepairAssumptionKind } from "../../domain/repair";
import { isOneText, QUOTES } from "./editChecks";
import type { AssumedPart, TextRange } from "./sourceReader";
import { endOfComment, endOfText, isBoundary, startsComment } from "./sourceReader";

/**
 * Says from the original alone what the range means under this assumption, and
 * exactly what must be written there. Null when the assumption does not fit. The
 * verifier has proved that a new piece starts at the start of the range. The check
 * has to prove where it ends. Which pieces stand behind it is for the caller.
 */
export type AssumptionCheck = (
  originalText: string,
  range: TextRange,
) => Pick<AssumedPart, "kind" | "written"> | null;

type Written = ReturnType<AssumptionCheck>;

const isStraightQuote = (char: string): boolean => char === '"' || char === "'";
/** A curly quote shows by its form where it opens a text and where it ends one. */
const canBeMissing = (char: string): boolean => isStraightQuote(char) || char === "`";

const KNOWN_ESCAPE = /^\\(?:["\\/bfnrt]|u[\dA-Fa-f]{4})$/u;

/**
 * The text of a range as JSON writes it, with every character and in the same order.
 * Null when it holds an escape that JSON does not know. `end` is the end of what
 * stands between its quotes.
 */
const writeText = (text: string, start: number, end: number): Written => {
  const quote = text.charAt(start);
  let unknownEscapes = 0;
  const content = text
    .slice(start + 1, end)
    .replace(/\\(?:u[\dA-Fa-f]{4}|[^])?|["\p{Cc}]/gu, (found) => {
      if (found === '"') return '\\"';
      if (!found.startsWith("\\")) return JSON.stringify(found).slice(1, -1);
      if (found === "\\'" && quote === "'") return "'";
      if (!KNOWN_ESCAPE.test(found)) unknownEscapes += 1;
      return found;
    });
  // Quotes of other kinds in it may be the ends of several texts.
  const range = { endOffset: end + 1, kind: "string", startOffset: start } as const;
  return unknownEscapes === 0 && (quote === '"' || isOneText(text, range))
    ? { kind: "string", written: `"${content}"` }
    : null;
};

/** The end of the text that starts here and ends on its line, or null. */
const endOnLine = (text: string, start: number): number | null => {
  let end = start + 1;
  for (; !isLineEnd(text.charAt(end)); end += 1) {
    const char = text.charAt(end);
    if (QUOTES.includes(char) || "{}[]".includes(char)) return null;
  }
  // No line follows.
  if (end >= text.length) return null;

  const line = text.slice(start + 1, end).trimEnd();
  const content = line.endsWith(",") ? line.slice(0, -1).trimEnd() : line;
  return content === "" || content.includes(",") ? null : start + 1 + content.length;
};

/** The end of the name that starts here and lacks its quote, or null. */
const endBeforeColon = (text: string, start: number): number | null => {
  const quote = text.charAt(start);
  let at = start + 1;
  while (text.charAt(at) !== quote) {
    if (isLineEnd(text.charAt(at))) return null;
    at += text.charAt(at) === "\\" ? 2 : 1;
  }
  // The quote at this place opens the value, so the value starts right behind it.
  const visible = /\S/gu;
  visible.lastIndex = at + 1;
  const [value = ""] = visible.exec(text) ?? [];
  if (value === "" || ",;:=}]".includes(value)) return null;

  const before = text.slice(start + 1, at).trimEnd();
  const name = before.slice(0, -1).trimEnd();
  const isName =
    before.endsWith(":") && name !== "" && !QUOTES.includes(name.slice(-1));
  return isName ? start + 1 + name.length : null;
};

/** The end of the input too. */
const isLineEnd = (char: string): boolean =>
  char === "" || char === "\n" || char === "\r";

export const ASSUMPTION_CHECKS: Readonly<
  Partial<Record<RepairAssumptionKind, AssumptionCheck>>
> = {
  /** Exactly one whole comment. A space, so that its neighbours stay apart. */
  comment: (text, { endOffset, startOffset }) =>
    startsComment(text, startOffset) && endOfComment(text, startOffset) === endOffset
      ? { kind: null, written: " " }
      : null,
  /** Exactly one closed text in straight quotes. All of it stays, breaks included. */
  "line-break-in-text": (text, { endOffset, startOffset }) =>
    isStraightQuote(text.charAt(startOffset)) &&
    endOfText(text, startOffset) === endOffset &&
    /[\n\r]/u.test(text.slice(startOffset, endOffset))
      ? writeText(text, startOffset, endOffset - 1)
      : null,
  /** All of the line up to its last visible character, or up to one final comma. */
  "missing-line-quote": (text, { endOffset, startOffset }) =>
    canBeMissing(text.charAt(startOffset)) && endOnLine(text, startOffset) === endOffset
      ? writeText(text, startOffset, endOffset)
      : null,
  /** All in front of the last colon, which the opening quote of the value follows. */
  "missing-name-quote": (text, { endOffset, startOffset }) =>
    canBeMissing(text.charAt(startOffset)) &&
    endBeforeColon(text, startOffset) === endOffset
      ? writeText(text, startOffset, endOffset)
      : null,
  /** Exactly one whole word. In the place of a name it gives no strict JSON. */
  "python-word": (text, { endOffset, startOffset }) => {
    if (!isBoundary(text.charAt(endOffset))) return null;
    switch (text.slice(startOffset, endOffset)) {
      case "True":
        return { kind: "literal", written: "true" };
      case "False":
        return { kind: "literal", written: "false" };
      case "None":
        return { kind: "literal", written: "null" };
      default:
        return null;
    }
  },
};

const RESERVED_WORD =
  /^(?:true|false|null|none|nil|undefined|nan|inf|infinity){1,2}$/iu;
const WORD_BEFORE_SEPARATOR = /[ \t\n\r]*[,}]/uy;

const isLiteralTypo = (word: string, literal: string): boolean => {
  const difference = word.length - literal.length;
  if (Math.abs(difference) > 1) return false;

  let at = 0;
  while (at < word.length && word[at] === literal[at]) at += 1;
  if (difference === 1) return word.slice(at + 1) === literal.slice(at);
  if (difference === -1) return word.slice(at) === literal.slice(at + 1);
  return (
    word.slice(at + 1) === literal.slice(at + 1) ||
    (word[at] === literal[at + 1] &&
      word[at + 1] === literal[at] &&
      word.slice(at + 2) === literal.slice(at + 2))
  );
};

/** The word and its right boundary. The verifier checks the property context. */
export const checkPlainPropertyWord: AssumptionCheck = (
  text,
  { startOffset, endOffset },
) => {
  const word = text.slice(startOffset, endOffset);
  WORD_BEFORE_SEPARATOR.lastIndex = endOffset;
  if (!/^[A-Za-z]+$/u.test(word) || !WORD_BEFORE_SEPARATOR.test(text)) return null;

  const lower = word.toLowerCase();
  if (
    RESERVED_WORD.test(word) ||
    isLiteralTypo(lower, "true") ||
    isLiteralTypo(lower, "false") ||
    isLiteralTypo(lower, "null")
  ) {
    return null;
  }
  return { kind: "string", written: `"${word}"` };
};
