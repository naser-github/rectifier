import {
  MAX_DIAGNOSTICS,
  type Diagnostic,
  type DiagnosticRepairState,
} from "../domain/diagnostics";
import { readJson, type JsonReadFailure } from "../engine/json/reader";
import type { RepairLimitBreach } from "../engine/repair/limits";
import {
  createRepairOutlook,
  type RepairOutlook,
} from "../engine/repair/repairOutlook";
import { PYTHON_WORDS } from "../engine/repair/looseForms";
import {
  locateErrorsOverLimit,
  locateJsonErrors,
  type LocatedError,
  type ManualProblem,
  type RepairableProblem,
} from "../engine/repair/locateErrors";

/** What a message can name: the word or property name, and the line. */
interface Shown {
  readonly word?: string;
  readonly line: number;
  /** The line of the last character before the error. */
  readonly commaLine?: number;
}

interface ErrorText {
  readonly code: string;
  readonly message: string | ((shown: Shown) => string);
  readonly explanation: string;
}

/** An empty or blank name would show as nothing between the quotes. */
const nameInWords = ({ word = "" }: Shown): string =>
  word.trim() === "" ? "the property name" : `"${word}"`;

const colonMessage = (shown: Shown): string =>
  `Expected a colon after ${nameInWords(shown)}.`;

const text = (
  code: string,
  message: ErrorText["message"],
  explanation: string,
): ErrorText => ({
  code: `json.${code}`,
  explanation,
  message,
});

const ERROR_TEXTS: Readonly<Record<ManualProblem | RepairableProblem, ErrorText>> = {
  "adjacent-values": text(
    "missing-comma",
    "Two values have nothing between them.",
    "JSON needs a comma or a colon here, and brackets or braces may be missing.",
  ),
  "array-not-closed": text(
    "missing-closing-delimiter",
    "This array is missing a closing bracket.",
    "Every [ needs a matching ].",
  ),
  "bad-character": text(
    "invalid-character",
    "This character is not valid here.",
    "Outside strings, JSON allows only values and the characters { } [ ] : and a comma.",
  ),
  "bad-number": text(
    "invalid-number",
    "This is not a valid number.",
    "A JSON number has no leading zero or plus sign and needs digits around its dot.",
  ),
  "bad-string": text(
    "invalid-string",
    "This string is not valid JSON.",
    "It holds a raw line break, or an escape that JSON does not know.",
  ),
  "bad-word": text(
    "invalid-symbol",
    "This word is not a JSON value.",
    "Text must be in double quotes. Only true, false and null go without them.",
  ),
  "byte-order-mark": text(
    "invalid-character",
    "An invisible mark stands before the JSON.",
    "Some programs write a byte order mark at the start of a file. JSON does not take it.",
  ),
  "code-fence": text(
    "invalid-character",
    "This character is not valid here.",
    "Lines with ``` mark code in Markdown. They are not part of the JSON.",
  ),
  "closer-in-text": text(
    "missing-closing-delimiter",
    "A closing bracket or brace may stand inside the quotes here.",
    "One is missing, and the text in front of this place or behind it has one at its edge.",
  ),
  "colon-expected": text(
    "missing-colon",
    colonMessage,
    "Each property is a name in quotes, a colon and a value.",
  ),
  "colon-in-text": text(
    "missing-colon",
    "A colon may stand inside the quotes here.",
    "It is missing, and the text in front of this place or behind it has one at its edge.",
  ),
  "comma-expected": text(
    "missing-comma",
    "Expected a comma or a closing delimiter.",
    "After a value comes a comma, or the } or ] that matches the opening one.",
  ),
  "comma-in-text": text(
    "missing-comma",
    "A comma may stand inside the quotes here.",
    "It is missing, and the text in front of this place or behind it has one at its edge.",
  ),
  comment: text(
    "invalid-comment",
    "Comments are not allowed in JSON.",
    "Remove the comment. JSON has no way to write one.",
  ),
  "content-after-end": text(
    "end-of-file-expected",
    "Unexpected content after the end of the JSON.",
    "A document holds one value. Remove the rest or put all values in one array.",
  ),
  "control-character": text(
    "invalid-string",
    "This string is not valid JSON.",
    "It holds a raw tab or another control character. JSON writes a tab as \\t.",
  ),
  "documents-to-array": text(
    "end-of-file-expected",
    "A second JSON document starts here.",
    "A document holds one value. Several values need a list around them.",
  ),
  "extra-comma": text(
    "value-expected",
    "This comma has nothing before it.",
    "A comma only goes between two values or two properties.",
  ),
  "final-semicolon": text(
    "invalid-character",
    "This character is not valid here.",
    "JSON has no semicolon at its end.",
  ),
  "inner-quote": text(
    "invalid-string",
    "This string is not valid JSON.",
    "It holds a quote next to a separator, a bracket or another quote, so it may be two texts.",
  ),
  "key-expected": text(
    "property-name-expected",
    "Expected a property name.",
    "Inside an object, each property starts with a name in double quotes.",
  ),
  "line-break-in-text": text(
    "invalid-string",
    "This string is not valid JSON.",
    "It holds a line break. JSON writes one as \\n.",
  ),
  "missing-colon": text(
    "missing-colon",
    colonMessage,
    "A colon goes between a property name and its value.",
  ),
  "missing-comma": text(
    "missing-comma",
    ({ line, commaLine = line }) =>
      commaLine < line
        ? `Missing comma at the end of line ${String(commaLine)}.`
        : `Missing comma at line ${String(line)}.`,
    "A comma goes between two values or two properties.",
  ),
  "missing-line-quote": text(
    "missing-closing-quote",
    "A closing quote may be missing on this line.",
    "This text runs on into the next line. JSON writes a line break in text as \\n.",
  ),
  "missing-name-quote": text(
    "missing-closing-quote",
    (shown) => `A closing quote may be missing after ${nameInWords(shown)}.`,
    "The property name runs on into its value. The name needs its own quotes.",
  ),
  "missing-outer-braces": text(
    "end-of-file-expected",
    "Braces are missing around these properties.",
    "Properties can only stand in an object, between { and }.",
  ),
  "mixed-separators": text(
    "invalid-character",
    "The items of this list are separated in two ways.",
    "Use only commas. A comma beside semicolons may belong to a number, as in 1,5;2,5.",
  ),
  "no-such-word": text(
    "invalid-symbol",
    ({ word }) => `JSON has no ${word ?? ""}.`,
    "Use null, a number, or text in double quotes instead.",
  ),
  "non-breaking-space": text(
    "invalid-character",
    "This is not a normal space.",
    "It is a non-breaking space, often copied from a web page. JSON does not take it.",
  ),
  "number-form": text(
    "invalid-number",
    "This is not a valid number.",
    "A JSON number has no plus sign and needs a digit before its dot, as in 0.5.",
  ),
  "object-not-closed": text(
    "missing-closing-delimiter",
    "This object is missing a closing brace.",
    "Every { needs a matching }.",
  ),
  "other-quote": text(
    "invalid-character",
    "Use straight double quotes here.",
    "JSON does not take curly quotes or backticks around names and text.",
  ),
  "plain-property-word": text(
    "invalid-symbol",
    ({ word }) => `The word "${word ?? ""}" may be text.`,
    "If this word is text, put it in double quotes.",
  ),
  "python-word": text(
    "invalid-symbol",
    ({ word }) => `JSON writes this as ${PYTHON_WORDS.get(word ?? "") ?? ""}.`,
    "JSON has only the words true, false and null, in small letters.",
  ),
  "single-quotes": text(
    "single-quote-delimiters",
    "Single quotes are not valid JSON string delimiters.",
    "JSON strings and property names use double quotes.",
  ),
  "trailing-comma": text(
    "trailing-comma",
    "Trailing comma is not allowed in JSON.",
    "No comma may follow the last value of an object or array.",
  ),
  "unclear-comma": text(
    "missing-comma",
    "A comma may be missing here.",
    "The number beside this place may also be part of a sum or of a longer number.",
  ),
  "unclear-space": text(
    "invalid-character",
    "This is not a normal space.",
    "It is a non-breaking space. A comma, a value or a part of a number may be missing here.",
  ),
  "unclosed-array": text(
    "missing-closing-delimiter",
    "This array is missing a closing bracket.",
    "The input ends while an array is open. The file may be cut off.",
  ),
  "unclosed-comment": text(
    "unexpected-end-of-comment",
    "The comment is not closed.",
    "JSON has no comments. Remove it.",
  ),
  "unclosed-inner-array": text(
    "missing-closing-delimiter",
    "This array is missing a closing bracket.",
    "This brace closes the object around the array, but no ] comes before it.",
  ),
  "unclosed-inner-object": text(
    "missing-closing-delimiter",
    "This object is missing a closing brace.",
    "This bracket closes the array around the object, but no } comes before it.",
  ),
  "unclosed-object": text(
    "missing-closing-delimiter",
    "This object is missing a closing brace.",
    "The input ends while an object is open. The file may be cut off.",
  ),
  "unclosed-string": text(
    "unexpected-end-of-string",
    "The string is not closed.",
    "A closing quote is missing, so the rest of the input cannot be checked.",
  ),
  "unquoted-name": text(
    "invalid-symbol",
    ({ word }) => `The property name "${word ?? ""}" needs double quotes.`,
    "In JSON every property name stands in double quotes.",
  ),
  "value-expected": text(
    "value-expected",
    "Expected a value here.",
    "A value is a string, a number, true, false, null, an object or an array.",
  ),
  "wrong-colon": text(
    "invalid-character",
    "JSON uses a colon here.",
    "Use a colon, not = or =>, between a property name and its value.",
  ),
  "wrong-comma": text(
    "invalid-character",
    "JSON uses a comma here.",
    "Use a comma, not a semicolon, between two values or two properties.",
  ),
};

const MAX_SHOWN_CHARACTERS = 40;

/** One line of at most 40 characters. Only the part that is shown is read. */
const shownWord = (source: string, start: number, end: number): string => {
  // A character takes at most two places, and a line break is two as well.
  const part = source.slice(start, Math.min(end, start + 2 * MAX_SHOWN_CHARACTERS + 2));
  const characters = Array.from(part.replace(/\r\n|[\n\r\u2028\u2029]/gu, " "));
  return characters.length > MAX_SHOWN_CHARACTERS
    ? `${characters.slice(0, MAX_SHOWN_CHARACTERS).join("")}…`
    : characters.join("");
};

const LIMIT_TEXTS: Readonly<Record<RepairLimitBreach["limit"], ErrorText>> = {
  changes: text(
    "too-many-errors",
    "This input has too many errors to check.",
    "Make sure that this is JSON, then fix it by hand.",
  ),
  depth: text(
    "nested-too-deeply",
    "This input is nested too deeply to check.",
    "Make sure that this is JSON, then fix it by hand.",
  ),
};

/** For a refusal of the reader that the token pass does not see. */
const READ_FAILURE_PROBLEMS: Readonly<Record<JsonReadFailure, ManualProblem>> = {
  "array-not-closed": "array-not-closed",
  "colon-expected": "colon-expected",
  "comma-expected": "comma-expected",
  "content-after-end": "content-after-end",
  "object-not-closed": "object-not-closed",
  "property-name-expected": "key-expected",
  "value-expected": "value-expected",
};

// ---------------------------------------------------------------------------
// Position: 1-based line and column from a 0-based character offset. LF, CRLF
// and CR each end a line, as in the editor. The text is read once for all
// errors.
// ---------------------------------------------------------------------------
const createPositionFinder = (
  text: string,
): ((offset: number) => { readonly line: number; readonly column: number }) => {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" || (text[i] === "\r" && text[i + 1] !== "\n")) {
      lineStarts.push(i + 1);
    }
  }

  return (offset) => {
    // The last line that starts at or before the offset.
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((lineStarts[middle] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    const end = Math.min(offset, text.length);
    return { column: end - (lineStarts[low] ?? 0) + 1, line: low + 1 };
  };
};

const toDiagnostic = (
  source: string,
  { code, explanation, message }: ErrorText,
  {
    isCertain,
    offset,
    shownEnd,
    shownStart,
  }: Pick<LocatedError, "isCertain" | "offset" | "shownEnd" | "shownStart">,
  repairState: DiagnosticRepairState,
  positionOf: ReturnType<typeof createPositionFinder>,
): Diagnostic => {
  const position = { ...positionOf(offset), offset };
  // The comma goes after the last character before the error, not at the error.
  let before = offset - 1;
  while (before >= 0 && " \t\r\n".includes(source[before] ?? "")) before -= 1;
  const shown: Shown = {
    line: position.line,
    ...(before >= 0 && { commaLine: positionOf(before).line }),
    ...(shownStart !== undefined &&
      shownEnd !== undefined && { word: shownWord(source, shownStart, shownEnd) }),
  };

  return {
    code,
    explanation,
    message: typeof message === "string" ? message : message(shown),
    position,
    reliability: isCertain ? "confirmed" : "uncertain-follow-on",
    repairState,
    severity: "error",
  };
};

export interface SourceCheck {
  /** The errors in document order, at most `MAX_DIAGNOSTICS` of them. */
  readonly diagnostics: readonly Diagnostic[];
  /** Counted over all errors, also those that `diagnostics` has no room for. */
  readonly hasUncertainErrors: boolean;
}

const NO_ERRORS: SourceCheck = { diagnostics: [], hasUncertainErrors: false };

const toSourceCheck = (
  errors: readonly LocatedError[],
  toListed: (error: LocatedError) => Diagnostic,
): SourceCheck => ({
  diagnostics: errors.slice(0, MAX_DIAGNOSTICS).map(toListed),
  hasUncertainErrors: errors.some((error) => !error.isCertain),
});

/**
 * Past the repair limits only the start of the document is read: the errors
 * there, or the reason when it has none.
 */
const checkOverLimit = (
  source: string,
  { errorPrefixEnd, limit }: RepairLimitBreach,
): SourceCheck => {
  const positionOf = createPositionFinder(source);
  const errors = locateJsonErrors(source.slice(0, errorPrefixEnd)).filter(
    (error) => error.offset < errorPrefixEnd,
  );

  return errors.some((error) => error.isCertain)
    ? toSourceCheck(errors, (error) =>
        toDiagnostic(source, ERROR_TEXTS[error.problem], error, "manual", positionOf),
      )
    : {
        diagnostics: [
          toDiagnostic(
            source,
            LIMIT_TEXTS[limit],
            { isCertain: true, offset: errorPrefixEnd },
            "manual",
            positionOf,
          ),
        ],
        hasUncertainErrors: false,
      };
};

const isStrictJson = (source: string): boolean => {
  try {
    JSON.parse(source);
    return true;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * The errors of `source`. Empty for valid JSON. Errors that may only follow from
 * an earlier one are marked `"uncertain-follow-on"`.
 *
 * A repairable error is "eligible", or "likely" when its repair rests on an
 * assumption, only when every error is repairable;
 * otherwise Repair JSON cannot run and it is "blocked". The engine decides
 * eligibility, and the caller applies it.
 */
export const checkSource = (
  source: string,
  /** Of the same source, when others need it as well. */
  outlook: RepairOutlook = createRepairOutlook(source),
): SourceCheck => {
  // The reader below keeps every value, so it takes far longer than the browser.
  if (isStrictJson(source)) return NO_ERRORS;

  const breach = outlook.breach();
  if (breach !== null) {
    // A missing quote can turn the rest of the input into a million errors.
    const errors = locateErrorsOverLimit(source, outlook);
    return errors === null
      ? checkOverLimit(source, breach)
      : listErrors(source, errors);
  }

  const errors = locateJsonErrors(source, outlook);
  if (errors.some((error) => error.isCertain)) return listErrors(source, errors);

  // The reader is the authority on validity: never report a refused text as valid.
  const read = readJson(source);
  if (read.ok) return NO_ERRORS;
  return listErrors(source, [
    {
      isCertain: true,
      isRepairable: false,
      offset: read.offset,
      problem: READ_FAILURE_PROBLEMS[read.failure],
    },
  ]);
};

const listErrors = (source: string, errors: readonly LocatedError[]): SourceCheck => {
  const isAllRepairable = errors.every((error) => error.isRepairable);
  const repairStateOf = (error: LocatedError): DiagnosticRepairState => {
    if (!error.isRepairable) return "manual";
    if (!isAllRepairable) return "blocked";
    return error.isLikely === true ? "likely" : "eligible";
  };
  const positionOf = createPositionFinder(source);

  return toSourceCheck(errors, (error) =>
    toDiagnostic(
      source,
      ERROR_TEXTS[error.problem],
      error,
      repairStateOf(error),
      positionOf,
    ),
  );
};

/** Only the errors of `checkSource`. */
export const parseDiagnostics = (source: string): readonly Diagnostic[] =>
  checkSource(source).diagnostics;
