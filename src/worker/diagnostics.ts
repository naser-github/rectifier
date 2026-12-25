import {
  MAX_DIAGNOSTICS,
  type Diagnostic,
  type DiagnosticRepairState,
} from "../domain/diagnostics";
import { readJson, type JsonReadFailure } from "../engine/json/reader";
import { findRepairLimitBreach, type RepairLimitBreach } from "../engine/repair/limits";
import {
  locateJsonErrors,
  type LocatedError,
  type ManualProblem,
  type RepairableProblem,
} from "../engine/repair/locateErrors";

interface ErrorText {
  readonly code: string;
  readonly message: string;
  readonly explanation: string;
}

const text = (code: string, message: string, explanation: string): ErrorText => ({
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
    "It holds a raw line break or tab, or an escape that JSON does not know.",
  ),
  "bad-word": text(
    "invalid-symbol",
    "This word is not a JSON value.",
    "Text must be in double quotes. Only true, false and null go without them.",
  ),
  "colon-expected": text(
    "missing-colon",
    "Expected a colon after the property name.",
    "Each property is a name in quotes, a colon and a value.",
  ),
  "comma-expected": text(
    "missing-comma",
    "Expected a comma or a closing delimiter.",
    "After a value comes a comma, or the } or ] that matches the opening one.",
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
  "extra-comma": text(
    "value-expected",
    "This comma has nothing before it.",
    "A comma only goes between two values or two properties.",
  ),
  "key-expected": text(
    "property-name-expected",
    "Expected a property name.",
    "Inside an object, each property starts with a name in double quotes.",
  ),
  "missing-colon": text(
    "missing-colon",
    "Missing colon.",
    "A colon goes between a property name and its value.",
  ),
  "missing-comma": text(
    "missing-comma",
    "Missing comma.",
    "A comma goes between two values or two properties.",
  ),
  "object-not-closed": text(
    "missing-closing-delimiter",
    "This object is missing a closing brace.",
    "Every { needs a matching }.",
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
  "value-expected": text(
    "value-expected",
    "Expected a value here.",
    "A value is a string, a number, true, false, null, an object or an array.",
  ),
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
  errorText: ErrorText,
  offset: number,
  isCertain: boolean,
  repairState: DiagnosticRepairState,
  positionOf: ReturnType<typeof createPositionFinder>,
): Diagnostic => ({
  ...errorText,
  position: { ...positionOf(offset), offset },
  reliability: isCertain ? "confirmed" : "uncertain-follow-on",
  repairState,
  severity: "error",
});

/**
 * Past the repair limits only the start of the document is read: the errors
 * there, or the reason when it has none.
 */
const overLimitDiagnostics = (
  source: string,
  { errorPrefixEnd, limit }: RepairLimitBreach,
): readonly Diagnostic[] => {
  const positionOf = createPositionFinder(source);
  const errors = locateJsonErrors(source.slice(0, errorPrefixEnd)).filter(
    (error) => error.offset < errorPrefixEnd,
  );

  return errors.some((error) => error.isCertain)
    ? errors
        .slice(0, MAX_DIAGNOSTICS)
        .map((error) =>
          toDiagnostic(
            ERROR_TEXTS[error.problem],
            error.offset,
            error.isCertain,
            "manual",
            positionOf,
          ),
        )
    : [toDiagnostic(LIMIT_TEXTS[limit], errorPrefixEnd, true, "manual", positionOf)];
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
 * The errors of `source`, in document order, at most `MAX_DIAGNOSTICS` of them.
 * Empty for valid JSON. Errors that may only follow from an earlier one are
 * marked `"uncertain-follow-on"`.
 *
 * A repairable error is "eligible" only when every error is repairable;
 * otherwise Repair JSON cannot run and it is "blocked". The engine decides
 * eligibility, and the caller applies it.
 */
export const parseDiagnostics = (source: string): readonly Diagnostic[] => {
  // Before the reader, which builds the whole tree up to the first error.
  const breach = findRepairLimitBreach(source);
  if (breach !== null && !isStrictJson(source)) {
    return overLimitDiagnostics(source, breach);
  }

  const read = readJson(source);

  if (read.ok) {
    return [];
  }

  let errors = locateJsonErrors(source);
  // The reader is the authority on validity: never report a refused text as
  // valid.
  if (!errors.some((error) => error.isCertain)) {
    errors = [
      {
        isCertain: true,
        isRepairable: false,
        offset: read.offset,
        problem: READ_FAILURE_PROBLEMS[read.failure],
      },
    ];
  }

  const isAllRepairable = errors.every((error) => error.isRepairable);
  const repairStateOf = (error: LocatedError): DiagnosticRepairState => {
    if (!error.isRepairable) return "manual";
    return isAllRepairable ? "eligible" : "blocked";
  };
  const positionOf = createPositionFinder(source);

  return errors
    .slice(0, MAX_DIAGNOSTICS)
    .map((error) =>
      toDiagnostic(
        ERROR_TEXTS[error.problem],
        error.offset,
        error.isCertain,
        repairStateOf(error),
        positionOf,
      ),
    );
};
