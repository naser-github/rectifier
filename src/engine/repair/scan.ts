/**
 * One pass over the tokens that finds every syntax fix. It reads JSON grammar
 * with a small set of allowed fixes: add a comma between two complete values,
 * add a colon after a key, drop a trailing comma and add closers that the end of
 * the input is missing. What a text needs does not depend on the structure, so
 * `textRepairs` in `rules.ts` finds that.
 *
 * When closers are missing, one of them may belong earlier, in front of a later
 * value. The scan follows each such place as well, so that a repair is only
 * called safe when a single meaning is left.
 */
import type { Lexeme, LexemeKind, LexemeList, LexemeProblem } from "./lexemes";
import { createLexemeStore } from "./lexemes";
import { CODE_FENCE, isLineBreak, isQuoteMark } from "./textBounds";
import { mayBeSeveralTexts, readText } from "./textChanges";
import type { RepairToken } from "./tokenizer";

export type ScanRuleId =
  | "missing-closing-delimiter"
  | "missing-colon"
  | "missing-comma"
  | "trailing-comma";

export interface Fix {
  readonly ruleId: ScanRuleId;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly replacement: string;
}

/** Newest fix first. Paths share their tails, so a new branch copies nothing. */
export interface FixList {
  readonly fix: Fix;
  readonly previous: FixList | null;
}

type Path = FixList | null;

export type ScanResult =
  /** One list of fixes, in document order, per possible meaning. */
  | { readonly kind: "found"; readonly paths: readonly (readonly Fix[])[] }
  /** No meaning can be reached with the allowed fixes. */
  | { readonly kind: "none" }
  /** A closer can belong in more places than are worth offering. */
  | { readonly kind: "too-many" };

export type PlainScan =
  | { readonly isFollowed: true; readonly firstFix: Fix | null }
  /** The grammar cannot be followed past the lexeme at this index. */
  | { readonly isFollowed: false; readonly stoppedAt: number; readonly expect: Expect };

export const MAX_MEANINGS = 4;
// More branches than this at one time means that the structure is unknown.
const MAX_STATES = 32;

/** For places where the grammar already guarantees the value. */
const present = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) {
    throw new Error("Repair scan lost its place.");
  }
  return value;
};

/**
 * Groups quotes and content into one value. Returns null when a token is
 * malformed: no fix may work around it. With `keepsProblems` a malformed token
 * becomes a value that names its problem, so that later errors can be located.
 */
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
): LexemeList | null;
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
  keepsProblems: true,
): LexemeList;
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
  keepsProblems = false,
): LexemeList | null {
  const lexemes = createLexemeStore(input.length);
  const lastLexeme = () => lexemes.get(lexemes.length - 1);

  /** Scalars that touch a broken one, such as "@bad", are one broken value. */
  const addScalar = (start: number, end: number, problem: LexemeProblem | null) => {
    const last = lastLexeme();
    if (
      keepsProblems &&
      last?.kind === "value" &&
      !last.isString &&
      last.endOffset === start &&
      (problem !== null || last.problem !== undefined)
    ) {
      lexemes.replaceLast({
        ...last,
        endOffset: end,
        problem: joinedProblem(last.problem, problem),
      });
      return;
    }

    lexemes.add({
      ...valueLexeme(start, end, false, false),
      isEndUnknown: problem === "other-quote",
      problem: problem ?? undefined,
    });
  };

  const rest = tokens[Symbol.iterator]() as Iterator<RepairToken, undefined>;
  for (let read = rest.next(); read.done !== true; read = rest.next()) {
    const token = read.value;

    if (token.kind !== "syntax") {
      const isBroken = token.kind === "invalid" || token.kind === "unknown";
      if (isBroken && !keepsProblems) {
        return null;
      }
      const problem = isBroken ? wordProblem(token.kind, token.source) : null;
      addScalar(token.startOffset, token.endOffset, problem);
      continue;
    }

    const isMarked = isQuoteMark(token.source);
    if (token.source !== '"' && token.source !== "'" && !isMarked) {
      lexemes.add({
        endOffset: token.endOffset,
        isEndUnknown: false,
        isSingleQuoted: false,
        isString: false,
        kind: (token.source === "=>" ? "=" : token.source) as LexemeKind,
        problem: undefined,
        startOffset: token.startOffset,
      });
      continue;
    }

    const content = present(rest.next().value);
    const isClosed = content.kind === "string";
    const state = isClosed
      ? readText(input, token.startOffset, content.endOffset + 1)
      : "broken";
    const isSound = state === "sound" || state === "with-controls";
    if (!isSound && !keepsProblems) {
      return null;
    }
    const lexeme = valueLexeme(
      token.startOffset,
      // An unclosed string has no closing quote to step over.
      content.endOffset + (isClosed ? 1 : 0),
      true,
      token.source === "'",
    );
    if (isSound) {
      const unclear = unclearNeighbour(input, lexemes, lexeme);
      if (unclear !== null && !keepsProblems) return null;
      if (unclear !== null && unclear !== lexeme) {
        lexemes.replaceLast({ ...unclear, problem: "inner-quote" });
      }
      const controls = state === "with-controls" ? "control-character" : undefined;
      lexemes.add({
        ...lexeme,
        problem: unclear === lexeme ? "inner-quote" : controls,
      });
    } else if (isMarked) {
      lexemes.add({
        ...lexeme,
        // “a": "b” may be two texts with mixed quotes.
        isEndUnknown: content.source.includes('"'),
        problem: "other-quote",
      });
    } else if (
      // A quote that touches the value before it may be a closing one itself.
      !isTouchingValue(lastLexeme(), lexeme.startOffset) &&
      isRunOver(input, content.source, isClosed ? lexeme.endOffset : null)
    ) {
      lexemes.add({ ...lexeme, isEndUnknown: true, problem: "missing-line-quote" });
    } else {
      const closedProblem = state === "inner-quote" ? "inner-quote" : "bad-string";
      lexemes.add({ ...lexeme, problem: isClosed ? closedProblem : "unclosed-string" });
    }
    // The closing quote says nothing more.
    if (isClosed) rest.next();
  }

  return lexemes;
}

/**
 * A text in double quotes is one text, except where a text in other quotes stands
 * beside it with no separator, as in `'a' "b“,'c"`. There the quotes are mixed,
 * so its own inner quotes may be ends too. Gives the text that is in doubt.
 */
const unclearNeighbour = (
  input: string,
  lexemes: LexemeList,
  next: Lexeme,
): Lexeme | null => {
  if (lexemes.kindAt(lexemes.length - 1) !== "value") return null;
  const previous = lexemes.get(lexemes.length - 1);
  if (previous?.isString !== true) return null;

  const isDouble = ({ startOffset }: Lexeme) => input[startOffset] === '"';
  if (isDouble(previous) === isDouble(next)) return null;
  const text = isDouble(next) ? next : previous;
  // A broken text already has its own problem.
  if (text.problem !== undefined && text.problem !== "control-character") return null;
  return mayBeSeveralTexts(input, text.startOffset, text.endOffset) ? text : null;
};

/** "None@" is no longer the word None, and the quote in "5”" opens no text. */
const joinedProblem = (
  first: LexemeProblem | undefined,
  second: LexemeProblem | null,
): LexemeProblem => {
  if (first === "python-word" || first === "no-such-word") return "bad-word";
  return first ?? (second === null || second === "other-quote" ? "bad-word" : second);
};

export const isTouchingValue = (
  previous: Lexeme | undefined,
  offset: number,
): boolean => previous?.kind === "value" && previous.endOffset === offset;

// The start of a word. A separator, a bracket or another quote is not one.
const WORD_START = /[^\s{}[\]:,;=+/#"']/u;
const ONLY_STRUCTURE = /^[\s{}[\]:,]*$/u;

/**
 * Whether a string most likely lost its closing quote on its own line. Its end
 * is then the opening quote of a later text: only brackets, commas and spaces
 * stand before it on its line, and a word starts right after it. A real line
 * break inside a closed text does not look like this.
 */
const isRunOver = (input: string, content: string, end: number | null): boolean => {
  let lastBreak = content.length - 1;
  while (lastBreak >= 0 && !isLineBreak(content[lastBreak])) lastBreak -= 1;
  if (lastBreak < 0) return false;

  return (
    end === null ||
    (WORD_START.test(input.charAt(end)) &&
      ONLY_STRUCTURE.test(content.slice(lastBreak + 1)))
  );
};

const PYTHON_WORDS = new Set(["True", "False", "None"]);
const MISSING_WORDS = new Set(["undefined", "NaN", "Infinity", "-Infinity"]);

const wordProblem = (kind: "invalid" | "unknown", source: string): LexemeProblem => {
  if (kind === "unknown") {
    return source !== CODE_FENCE && isQuoteMark(source[0])
      ? "other-quote"
      : "bad-character";
  }
  if (PYTHON_WORDS.has(source)) return "python-word";
  if (MISSING_WORDS.has(source)) return "no-such-word";
  return /^[-+.\d]/u.test(source) ? "bad-number" : "bad-word";
};

const valueLexeme = (
  startOffset: number,
  endOffset: number,
  isString: boolean,
  isSingleQuoted: boolean,
): Lexeme => ({
  endOffset,
  isEndUnknown: false,
  isSingleQuoted,
  isString,
  kind: "value",
  problem: undefined,
  startOffset,
});

/** The open containers. Equal shapes are the same object, so states can merge. */
export interface Stack {
  readonly id: number;
  readonly depth: number;
  readonly opener: "{" | "[" | null;
  readonly parent: Stack | null;
  readonly children: Map<string, Stack>;
}

export type Expect =
  | "value"
  | "first-item"
  | "first-key"
  | "key"
  | "colon"
  | "after-value";

export interface State {
  readonly stack: Stack;
  readonly expect: Expect;
  readonly paths: readonly Path[];
}

export const scanRepairs = (input: string, lexemes: LexemeList): ScanResult =>
  createScan(input, lexemes).meanings();

/** Only the pass without branches, for eligibility. */
export const scanPlain = (input: string, lexemes: LexemeList): PlainScan =>
  createScan(input, lexemes).plain();

export const createScan = (input: string, lexemes: LexemeList) => {
  let ids = 0;
  const root: Stack = {
    children: new Map(),
    depth: 0,
    id: 0,
    opener: null,
    parent: null,
  };

  const push = (stack: Stack, opener: "{" | "["): Stack => {
    let child = stack.children.get(opener);
    if (child === undefined) {
      ids += 1;
      child = {
        children: new Map(),
        depth: stack.depth + 1,
        id: ids,
        opener,
        parent: stack,
      };
      stack.children.set(opener, child);
    }
    return child;
  };

  const withFix = (state: State, fix: Fix): State => ({
    ...state,
    paths: state.paths.map((previous) => ({ fix, previous })),
  });

  /** Reads one lexeme. Null when this state cannot take it. */
  const step = (state: State, index: number): State | null => {
    const lexeme = present(lexemes.get(index));
    const previous = lexemes.get(index - 1);
    const { stack, expect } = state;
    const { kind } = lexeme;
    const isValueStart = kind === "value" || kind === "{" || kind === "[";
    // Two scalars with nothing between them may be one broken value.
    const isGlued =
      kind === "value" &&
      previous?.kind === "value" &&
      previous.endOffset === lexeme.startOffset;

    const close = (next: State): State => ({
      ...next,
      expect: "after-value",
      stack: present(stack.parent),
    });
    const dropTrailingComma = (): State =>
      close(
        withFix(state, {
          endOffset: present(previous).endOffset,
          replacement: "",
          ruleId: "trailing-comma",
          startOffset: present(previous).startOffset,
        }),
      );
    const insert = (ruleId: ScanRuleId, replacement: string): Fix => ({
      endOffset: present(previous).endOffset,
      replacement,
      ruleId,
      startOffset: present(previous).endOffset,
    });

    switch (expect) {
      case "value":
      case "first-item":
        if (kind === "{" || kind === "[") {
          return {
            ...state,
            expect: kind === "{" ? "first-key" : "first-item",
            stack: push(stack, kind),
          };
        }
        if (kind === "value") return { ...state, expect: "after-value" };
        if (kind !== "]" || stack.opener !== "[") return null;
        if (expect === "first-item") return close(state);
        return previous?.kind === "," ? dropTrailingComma() : null;

      case "first-key":
      case "key":
        if (kind === "value" && lexeme.isString) return { ...state, expect: "colon" };
        if (kind !== "}") return null;
        return expect === "first-key" ? close(state) : dropTrailingComma();

      case "colon": {
        if (kind === ":") return { ...state, expect: "value" };
        if (!isValueStart || isGlued) return null;
        const colon = withFix(state, insert("missing-colon", ":"));
        return step({ ...colon, expect: "value" }, index);
      }

      case "after-value": {
        if (stack.opener === null) return null;
        const isObject = stack.opener === "{";
        if (kind === ",") {
          return { ...state, expect: isObject ? "key" : "value" };
        }
        if (kind === (isObject ? "}" : "]")) return close(state);
        if (!isValueStart) return null;
        // In an object only a key with its colon proves where a comma belongs.
        // In an array nothing proves it for two touching values.
        const isKey = lexeme.isString && lexemes.kindAt(index + 1) === ":";
        if (isObject ? !isKey : isGlued) return null;
        const comma = withFix(state, insert("missing-comma", ","));
        return step({ ...comma, expect: isObject ? "key" : "value" }, index);
      }
    }
  };

  /** A comma, present or missing, with a later value behind it. */
  const isSeparator = (state: State, index: number): boolean => {
    const kind = lexemes.kindAt(index);
    const next = lexemes.kindAt(index + 1);

    return (
      state.expect === "after-value" &&
      (kind === "value" ||
        kind === "{" ||
        kind === "[" ||
        (kind === "," && next !== "}" && next !== "]"))
    );
  };

  /** The state itself, and each way to close containers in front of a value. */
  const branches = (state: State, index: number, maxClosed: number): State[] => {
    const found = [state];
    if (!isSeparator(state, index)) return found;

    const offset = present(lexemes.get(index - 1)).endOffset;
    let { stack } = state;
    let closers = "";
    while (closers.length < maxClosed && stack.depth > 1) {
      closers += stack.opener === "{" ? "}" : "]";
      stack = present(stack.parent);
      found.push(
        withFix(
          { ...state, stack },
          {
            endOffset: offset,
            replacement: closers,
            ruleId: "missing-closing-delimiter",
            startOffset: offset,
          },
        ),
      );
      if (found.length > MAX_STATES) break;
    }
    return found;
  };

  const run = (maxClosed: number): readonly State[] | "too-many" => {
    let states: readonly State[] = [start];

    for (let index = 0; index < lexemes.length && states.length > 0; index += 1) {
      // Fast path for almost every lexeme: one state and no place to branch.
      const [only] = states;
      if (states.length === 1 && only !== undefined && !isSeparator(only, index)) {
        const reached = step(only, index);
        states = reached === null ? [] : [reached];
        continue;
      }

      const next = new Map<string, State>();

      for (const state of states) {
        for (const branch of branches(state, index, maxClosed)) {
          const reached = step(branch, index);
          if (reached === null) continue;

          const key = `${String(reached.stack.id)}:${reached.expect}`;
          const merged = next.get(key);
          next.set(
            key,
            merged === undefined
              ? reached
              : {
                  ...merged,
                  paths: [...merged.paths, ...reached.paths].slice(0, MAX_MEANINGS + 1),
                },
          );
          if (next.size > MAX_STATES) return "too-many";
        }
      }

      states = [...next.values()];
    }

    // An input that ends inside a value, a key or an empty container is not done.
    return states.filter((state) => state.expect === "after-value");
  };

  /** Adds the closers that the end of the input is missing. */
  const finish = (state: State): State => {
    let { stack } = state;
    let closers = "";
    while (stack.parent !== null) {
      closers += stack.opener === "{" ? "}" : "]";
      stack = stack.parent;
    }
    return closers === ""
      ? state
      : withFix(state, {
          endOffset: input.length,
          replacement: closers,
          ruleId: "missing-closing-delimiter",
          startOffset: input.length,
        });
  };

  // Without branches: it also tells how many closers the end is missing.
  const runPlain = (): { readonly state: State; readonly stoppedAt: number | null } => {
    let state = start;
    for (let index = 0; index < lexemes.length; index += 1) {
      const next = step(state, index);
      if (next === null) return { state, stoppedAt: index };
      state = next;
    }
    // An input that ends inside a value, a key or an empty container is not done.
    return { state, stoppedAt: state.expect === "after-value" ? null : lexemes.length };
  };

  const start: State = { expect: "value", paths: [null], stack: root };

  return {
    finish,
    start,
    step,
    plain(): PlainScan {
      const { state, stoppedAt } = runPlain();
      if (stoppedAt !== null) {
        return { expect: state.expect, isFollowed: false, stoppedAt };
      }
      let node = finish(state).paths[0] ?? null;
      while (node !== null && node.previous !== null) node = node.previous;
      return { firstFix: node?.fix ?? null, isFollowed: true };
    },
    meanings(): ScanResult {
      const { state: plain, stoppedAt } = runPlain();
      if (stoppedAt !== null) return { kind: "none" };
      const missing = plain.stack.depth;
      const finished = missing === 0 ? [plain] : run(missing);
      if (finished === "too-many") return { kind: "too-many" };

      const paths = finished.flatMap((state) => finish(state).paths);

      return paths.length > MAX_MEANINGS
        ? { kind: "too-many" }
        : { kind: "found", paths: paths.map(toList) };
    },
  };
};

const toList = (path: Path): readonly Fix[] => {
  const fixes: Fix[] = [];
  for (let node = path; node !== null; node = node.previous) {
    fixes.push(node.fix);
  }
  return fixes.reverse();
};
