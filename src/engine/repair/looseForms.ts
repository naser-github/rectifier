/**
 * Forms that JSON does not take, but that have one clear meaning: a name without
 * quotes, `.5` and `+1`, and characters around the JSON that hold no data. The
 * search, the limit check and the error list all use this, so that they agree.
 */
import type { OuterChangeKind } from "../../domain/repair";

/** An invisible mark that some programs write at the start of a file. */
export const BYTE_ORDER_MARK = "\ufeff";
export const NON_BREAKING_SPACE = "\u00a0";
export const CODE_FENCE = "```";

/** Characters around the values that a repair removes, or turns into a space. */
export interface OuterPart {
  readonly kind: OuterChangeKind;
  readonly startOffset: number;
  readonly endOffset: number;
  /** False for a space where a value, or a part of one, may be missing. */
  readonly isClear: boolean;
}

const NAME_START = /^[\p{L}_$]/u;
// One character at a time: a match of millions of astral letters overflows the stack.
const NO_NAME_CHARACTER = /[^\p{L}\p{Nd}_$-]/u;
/** As a value these words have another type, so the name may not be a text. */
const VALUE_WORD = /^(?:true|false|null|none|nil|nan|undefined|inf|infinity)$/iu;

/** The caller checks that a colon, or what stands for one, comes behind it. */
export const isBareName = (word: string): boolean =>
  NAME_START.test(word) && !NO_NAME_CHARACTER.test(word) && !VALUE_WORD.test(word);

const EXPONENT = String.raw`(?:[eE][+-]?\d+)?`;
const NUMBER_FORM = new RegExp(
  String.raw`^(?:-?\.\d+|\+(?:0|[1-9]\d*)(?:\.\d+)?)${EXPONENT}$`,
  "u",
);

/** `.5`, `-.5` or `+1`. In any other form a digit may be missing. */
export const isNumberForm = (word: string): boolean => NUMBER_FORM.test(word);

/** Works on the digits, never on the value, so none is lost. */
export const toJsonNumber = (word: string): string => {
  if (word.startsWith("+")) return word.slice(1);
  return word.startsWith("-") ? `-0${word.slice(1)}` : `0${word}`;
};

/** Words of Python, and what JSON writes for them. */
export const PYTHON_WORDS: ReadonlyMap<string, string> = new Map([
  ["False", "false"],
  ["None", "null"],
  ["True", "true"],
]);

/** The lines that mark the whole input as code, each with its line break. */
export interface CodeFence {
  readonly openStart: number;
  readonly openEnd: number;
  readonly closeStart: number;
  readonly closeEnd: number;
}

const NO_FENCE: CodeFence = {
  closeEnd: -1,
  closeStart: -1,
  openEnd: -1,
  openStart: -1,
};
const OPENING_LINE = /```(?:json)?[ \t]*(?:\r\n|\r|\n)/uy;
const SPACES = " \t\r\n";

/** All offsets are -1 without a complete fence. */
export const findCodeFence = (input: string): CodeFence => {
  let openStart = input.startsWith(BYTE_ORDER_MARK) ? 1 : 0;
  while (openStart < input.length && SPACES.includes(input.charAt(openStart))) {
    openStart += 1;
  }
  OPENING_LINE.lastIndex = openStart;
  if (!OPENING_LINE.test(input)) return NO_FENCE;
  const openEnd = OPENING_LINE.lastIndex;

  let closeEnd = input.length;
  while (SPACES.includes(input.charAt(closeEnd - 1))) closeEnd -= 1;
  const mark = closeEnd - CODE_FENCE.length;
  if (!input.startsWith(CODE_FENCE, mark)) return NO_FENCE;
  const lineBreak = input.charAt(mark - 1);
  if (lineBreak !== "\n" && lineBreak !== "\r") return NO_FENCE;

  const isPair = lineBreak === "\n" && input.charAt(mark - 2) === "\r";
  const closeStart = mark - (isPair ? 2 : 1);
  return closeStart < openEnd ? NO_FENCE : { closeEnd, closeStart, openEnd, openStart };
};
