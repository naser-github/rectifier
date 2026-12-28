/**
 * Finds the ways to read the texts of an input when one of them lacks its closing
 * quote or holds a line break. Where a text can end in two places, the reading splits
 * into branches. A branch ends at the first thing that no repair can take, which is
 * mostly the next word: in `"x,\n  "b": 1` the first text cannot end in front of `b`.
 *
 * It knows no grammar. The search that follows decides which ways can be repaired. A
 * branch is only dropped here when that search would surely refuse it. A text can also
 * end where no rule closes it, as in `"Hello, Bob\n" 1`, where the first line holds a
 * comma. Such a way is refused, not dropped: when it has a meaning, no other way is the
 * only one.
 */
import type { RepairAssumption, RepairAssumptionKind } from "../../domain/repair";
import { MAX_REPAIR_CHANGES } from "./limits";
import {
  BYTE_ORDER_MARK,
  CODE_FENCE,
  findCodeFence,
  isBareName,
  isNumberForm,
  NON_BREAKING_SPACE,
  PYTHON_WORDS,
} from "./looseForms";
import { MAX_MEANINGS } from "./meanings";
import {
  createMarkReader,
  endOfComment,
  endOfString,
  isCommentStart,
  isLineBreak,
  isQuoteMark,
} from "./textBounds";
import { readText, type TextForm } from "./textChanges";
import { endOfWord, isPlainValue } from "./tokenizer";

export interface TextAssumption extends RepairAssumption {
  /** No rule allows it, so what stands in the text is of no interest. */
  readonly isRefused?: true;
}

export interface TextWay {
  /** In the order of the text. Empty for the input as it is. */
  readonly assumptions: readonly TextAssumption[];
  /** It is a way to read the input, but no repair may offer it. */
  readonly isRefused: boolean;
}

/** Newest first. Branches share their tails, so a split copies nothing. */
interface AssumptionList {
  /** Null when the way is refused for another reason than an assumption. */
  readonly assumption: TextAssumption | null;
  readonly previous: AssumptionList | null;
  /** Also when an earlier one is. */
  readonly isRefused: boolean;
}

type TextKind = "line-break-in-text" | "missing-line-quote" | "missing-name-quote";

type Last =
  | "start"
  /** A comma or semicolon. */
  | "separator"
  /** A colon, or what stands for one. */
  | "colon"
  | "open-list"
  | "open-object"
  | "closer"
  /** A number or a word. */
  | "word"
  | "text";

interface Branch {
  offset: number;
  last: Last;
  lastEnd: number;
  /** About a text that was read last. */
  isDoubleQuoted: boolean;
  isAssumed: boolean;
  /** That text ends at the end of its line, so something must follow it. */
  isCutAtLine: boolean;
  /** Only a colon can follow what was read last. */
  needsColon: boolean;
  /** Also negative, when braces are closed that were never opened. */
  openObjects: number;
  /** The most assumptions of its ways, without the common ones. */
  assumed: number;
  /** One for each way to get here. */
  ways: readonly (AssumptionList | null)[];
}

/** More than this at one time means that the end of the texts is unknown. */
const MAX_BRANCHES = 8;

const BACKSLASH = 92;
const NO_VALUE_START = ",;:=}]";
const SPACE = /\s/u;
const BRACKETS = "{}[]";

export const findTextWays = (input: string): readonly TextWay[] | "too-many" => {
  const endOfMarked = createMarkReader(input);
  const fence = findCodeFence(input);
  /** What every way has. The branches hold only what comes behind it. */
  const common: RepairAssumption[] = [];

  // Properties without their outer braces are in an object as well.
  const [firstToken = ""] = /\S/u.exec(input.slice(Math.max(0, fence.openEnd))) ?? [];
  const mayLackBraces =
    firstToken === '"' || firstToken === "'" || isQuoteMark(firstToken);

  let branches: Branch[] = [
    {
      assumed: 0,
      isAssumed: false,
      isCutAtLine: false,
      isDoubleQuoted: false,
      last: "start",
      lastEnd: -1,
      needsColon: false,
      offset: 0,
      openObjects: mayLackBraces ? 1 : 0,
      ways: [null],
    },
  ];
  const finished: (AssumptionList | null)[] = [];

  const assume = (
    branch: Branch,
    kind: RepairAssumptionKind,
    startOffset: number,
    endOffset: number,
  ): void => {
    addToWays(branch, { endOffset, kind, startOffset }, false);
  };

  const addToWays = (
    branch: Branch,
    assumption: TextAssumption | null,
    isRefused: boolean,
  ): void => {
    branch.assumed += 1;
    branch.ways = branch.ways.map((previous) => ({
      assumption,
      isRefused: isRefused || previous?.isRefused === true,
      previous,
    }));
  };

  /** Takes one character of structure. */
  const takeStructure = (branch: Branch, last: Last, end: number): boolean => {
    if (branch.needsColon && last !== "colon") return false;
    branch.needsColon = false;
    branch.last = last;
    branch.offset = end;
    return true;
  };

  const takeWord = (branch: Branch): boolean => {
    const start = branch.offset;
    const end = endOfWord(input, start);
    const isTouching =
      (branch.last === "word" || branch.last === "text") && branch.lastEnd === start;
    if (end === start || branch.needsColon || isTouching) return false;

    const word = input.slice(start, end);
    if (PYTHON_WORDS.has(word)) assume(branch, "python-word", start, end);
    else if (!isPlainValue(word) && !isNumberForm(word)) {
      if (!isBareName(word)) return false;
      branch.needsColon = true;
    }
    branch.last = "word";
    branch.lastEnd = end;
    branch.offset = end;
    return true;
  };

  /** Every place where the text at this quote can end, as one branch for each. */
  const splitAtText = (branch: Branch): Branch[] => {
    const { last, lastEnd, offset: start } = branch;
    if (branch.needsColon || input.startsWith(CODE_FENCE, start)) return [];
    const quote = input.charAt(start);
    const isDoubleQuoted = quote === '"';
    const isTouching = (last === "word" || last === "text") && lastEnd === start;
    const isMixed = last === "text" && branch.isDoubleQuoted !== isDoubleQuoted;
    const found: Branch[] = [];

    const add = (end: number, kind: TextKind | null, isAllowed = true): void => {
      // Beside quotes of another kind the end of a text proves nothing.
      const isRefused = !isAllowed || (isMixed && (kind !== null || branch.isAssumed));
      const next: Branch = {
        ...branch,
        isAssumed: kind !== null,
        isCutAtLine: kind === "missing-line-quote",
        isDoubleQuoted,
        last: "text",
        lastEnd: end,
        // Two touching values may be one. Only the name of a property is clear.
        needsColon: isTouching || kind === "missing-name-quote",
        offset: end,
      };
      if (kind !== null) {
        const assumption = { endOffset: end, kind, startOffset: start };
        addToWays(
          next,
          isRefused ? { ...assumption, isRefused } : assumption,
          isRefused,
        );
      } else if (isRefused) addToWays(next, null, true);
      found.push(next);
    };
    const isSound = (end: number, form: TextForm): boolean => {
      const state = readText(input, start, end, undefined, form);
      return state === "sound" || state === "with-controls";
    };
    /** A text that may be several texts is still one of the ways to read it. */
    const addAssumed = (end: number, kind: TextKind, isAllowed: boolean): void => {
      const form = kind === "line-break-in-text" ? "with-line-breaks" : "unclosed";
      const state = readText(input, start, end, undefined, form);
      if (state === "broken") return;
      add(end, kind, isAllowed && state !== "inner-quote");
    };

    if (!canLackItsQuote(quote)) {
      const end = endOfMarked(start);
      if (end > start + 1 && isSound(end, "closed")) add(end, null);
      return found;
    }

    const line = readLine(input, start);
    const closedEnd =
      quote === "`"
        ? endOfMarked(start)
        : line.stop === "quote"
          ? line.end + 1
          : start + 1;
    if (closedEnd > start + 1 && isSound(closedEnd, "closed")) add(closedEnd, null);

    if (line.stop === "quote") {
      const isNamePlace =
        branch.openObjects > 0 &&
        last !== "start" &&
        last !== "colon" &&
        last !== "open-list";
      const name = isNamePlace ? endOfOpenName(input, start, line.end) : null;
      if (name !== null) addAssumed(name.end, "missing-name-quote", name.isAllowed);
    }
    if (line.stop === "break") {
      const end = endOfString(input, start);
      if (end !== null) addAssumed(end, "line-break-in-text", quote !== "`");
      for (const { end: cutEnd, isAllowed } of endsOfOpenText(input, start, line)) {
        addAssumed(cutEnd, "missing-line-quote", isAllowed);
      }
    }
    return found;
  };

  /** Reads one token that is no text. False when no repair can take it. */
  const takeToken = (branch: Branch): boolean => {
    const { offset } = branch;
    if (offset === fence.openStart || offset === fence.closeStart) {
      branch.offset = offset === fence.openStart ? fence.openEnd : fence.closeEnd;
      return true;
    }
    const char = input.charAt(offset);
    switch (char) {
      case " ":
      case "\t":
      case "\n":
      case "\r":
      case NON_BREAKING_SPACE:
        branch.offset += 1;
        return true;
      case "{":
        branch.openObjects += 1;
        return takeStructure(branch, "open-object", offset + 1);
      case "[":
        return takeStructure(branch, "open-list", offset + 1);
      case "}":
        branch.openObjects -= 1;
        return takeStructure(branch, "closer", offset + 1);
      case "]":
        return takeStructure(branch, "closer", offset + 1);
      case ",":
      case ";":
        return takeStructure(branch, "separator", offset + 1);
      case ":":
        return takeStructure(branch, "colon", offset + 1);
      case "=":
        return takeStructure(
          branch,
          "colon",
          offset + (input.startsWith("=>", offset) ? 2 : 1),
        );
      default:
    }
    if (char === BYTE_ORDER_MARK && offset === 0) {
      branch.offset = 1;
      return true;
    }
    if (isCommentStart(input, offset)) {
      const end = endOfComment(input, offset);
      const isBlock = input.startsWith("/*", offset);
      const isClosed = end - offset >= 4 && input.startsWith("*/", end - 2);
      assume(branch, "comment", offset, end);
      branch.offset = end;
      return !isBlock || isClosed;
    }
    return takeWord(branch);
  };

  const isTextStart = (offset: number): boolean => {
    const char = input.charAt(offset);
    return (
      (char === '"' || char === "'" || isQuoteMark(char)) && offset !== fence.openStart
    );
  };

  while (branches.length > 0) {
    let [branch] = branches;
    if (branch === undefined) break;

    if (branches.length > 1) {
      // The one that is furthest behind, so that branches meet again.
      const behind = branches.reduce((first, other) =>
        other.offset < first.offset ? other : first,
      );
      branch = behind;
      const same = branches.filter((other) => isSamePlace(other, behind));
      if (same.length > 1) {
        // In the order of the branches, so that the first way stays the first.
        const [kept] = same;
        const ways = same.flatMap((other) => other.ways);
        if (kept === undefined || ways.length > MAX_MEANINGS) return "too-many";
        kept.ways = ways;
        kept.assumed = Math.max(...same.map(({ assumed }) => assumed));
        branches = branches.filter((other) => other === kept || !same.includes(other));
        branch = kept;
      }
    }

    // A way that has ended has only what was common up to there.
    if (finished.length === 0 && branches.length === 1 && branch.ways.length === 1) {
      const [only = null] = branch.ways;
      // Only a way that no repair may offer is left, and it stands in no other's way.
      if (only?.isRefused === true) return [];
      if (only !== null) {
        for (const assumption of toList(only)) common.push(assumption);
        branch.ways = [null];
        branch.assumed = 0;
      }
    }
    if (common.length + branch.assumed > MAX_REPAIR_CHANGES) return "too-many";

    if (branch.offset >= input.length) {
      if (!branch.needsColon && !(branch.last === "text" && branch.isCutAtLine)) {
        finished.push(...branch.ways);
      }
      branches = branches.filter((other) => other !== branch);
      continue;
    }

    if (!isTextStart(branch.offset)) {
      if (!takeToken(branch)) branches = branches.filter((other) => other !== branch);
    } else {
      const ends = splitAtText(branch);
      branches =
        branches.length === 1
          ? ends
          : branches.flatMap((other) => (other === branch ? ends : [other]));
      if (branches.length > MAX_BRANCHES) return "too-many";
    }
  }

  if (finished.length > MAX_MEANINGS) return "too-many";
  const [onlyWay] = finished;
  if (finished.length === 1 && onlyWay === null) {
    return [{ assumptions: common, isRefused: false }];
  }
  return finished.map((way) => ({
    assumptions: [...common, ...toList(way)],
    isRefused: way?.isRefused === true,
  }));
};

/** These stand on both sides of a text, so a missing one can be mistaken. */
const canLackItsQuote = (quote: string): boolean =>
  quote === '"' || quote === "'" || quote === "`";

interface Line {
  /** The place of what ended it. */
  readonly end: number;
  /** The next quote of the text, or the end of its line or of the input. */
  readonly stop: "break" | "end" | "quote";
  /** No quote and no bracket stands in it. */
  readonly isPlain: boolean;
  readonly firstComma: number;
}

const readLine = (input: string, start: number): Line => {
  const quote = input.charAt(start);
  let isPlain = true;
  let firstComma = Infinity;
  let offset = start + 1;
  for (; offset < input.length; offset += 1) {
    const char = input.charAt(offset);
    if (char === quote) return { end: offset, firstComma, isPlain, stop: "quote" };
    if (isLineBreak(char)) return { end: offset, firstComma, isPlain, stop: "break" };
    if (input.charCodeAt(offset) === BACKSLASH) {
      const next = input.charAt(offset + 1);
      // An escaped quote is a quote as well.
      if (next === '"' || next === "'") isPlain = false;
      if (!isLineBreak(next)) offset += 1;
    } else if (char === ",") firstComma = Math.min(firstComma, offset);
    else if (isPlain && isQuoteOrBracket(char)) isPlain = false;
  }
  return { end: offset, firstComma, isPlain, stop: "end" };
};

const isQuoteOrBracket = (char: string): boolean =>
  char === '"' || char === "'" || BRACKETS.includes(char) || isQuoteMark(char);

const endBeforeSpaces = (input: string, start: number, end: number): number => {
  let offset = end;
  while (offset > start && SPACE.test(input.charAt(offset - 1))) offset -= 1;
  return offset;
};

interface OpenEnd {
  readonly end: number;
  /** A rule may close the text here. */
  readonly isAllowed: boolean;
}

/**
 * The end of a name such as `"name: "John"`, where the quote at `quote` opens the
 * value. A value must stand directly behind that quote: in `"a: ": 1` it is the end of
 * the name. Not allowed when another quote already ends the name.
 */
const endOfOpenName = (input: string, start: number, quote: number): OpenEnd | null => {
  const colon = endBeforeSpaces(input, start + 1, quote) - 1;
  if (colon <= start || input.charAt(colon) !== ":") return null;
  const end = endBeforeSpaces(input, start + 1, colon);
  const last = input.charAt(end - 1);
  if (end === start + 1) return null;

  let value = quote + 1;
  while (value < input.length && SPACE.test(input.charAt(value))) value += 1;
  const isValue = value < input.length && !NO_VALUE_START.includes(input.charAt(value));
  const isAllowed = last !== '"' && last !== "'" && !isQuoteMark(last);
  return isValue ? { end, isAllowed } : null;
};

/**
 * The ends of a text that ends on its line: behind its last visible character, or in
 * front of one final comma. Not allowed when it holds another comma, a quote or a
 * bracket. A final semicolon may stand in the text or behind it, so that is a second
 * end, which no rule takes. None when the text would hold nothing.
 */
const endsOfOpenText = (
  input: string,
  start: number,
  { end: lineEnd, firstComma, isPlain }: Line,
): readonly OpenEnd[] => {
  const first = start + 1;
  let end = endBeforeSpaces(input, first, lineEnd);
  const last = input.charAt(end - 1);
  if (last === "," && end > first) end = endBeforeSpaces(input, first, end - 1);
  if (end === first) return [];

  const ends = [{ end, isAllowed: isPlain && firstComma >= end }];
  if (last === ";") {
    const inFront = endBeforeSpaces(input, first, end - 1);
    if (inFront > first) ends.push({ end: inFront, isAllowed: false });
  }
  return ends;
};

const isSamePlace = (first: Branch, second: Branch): boolean => {
  if (
    first.offset !== second.offset ||
    first.last !== second.last ||
    first.needsColon !== second.needsColon ||
    first.openObjects !== second.openObjects
  ) {
    return false;
  }
  if (first.last !== "text" && first.last !== "word") return true;
  return (
    first.lastEnd === second.lastEnd &&
    (first.last === "word" ||
      (first.isAssumed === second.isAssumed &&
        first.isCutAtLine === second.isCutAtLine &&
        first.isDoubleQuoted === second.isDoubleQuoted))
  );
};

const toList = (newest: AssumptionList | null): TextAssumption[] => {
  const list: TextAssumption[] = [];
  for (let node = newest; node !== null; node = node.previous) {
    if (node.assumption !== null) list.push(node.assumption);
  }
  return list.reverse();
};
