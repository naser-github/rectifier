/**
 * One pass over the tokens that finds every syntax fix. It reads JSON grammar
 * with a small set of allowed fixes: add a comma between two complete values,
 * add a colon after a key, drop a trailing comma, turn single quotes into
 * double quotes and add closers that the end of the input is missing.
 *
 * When closers are missing, one of them may belong earlier, in front of a later
 * value. The scan follows each such place as well, so that a repair is only
 * called safe when a single meaning is left.
 */
import type { RepairToken } from "./tokenizer";

export type SyntaxRepairRuleId =
  | "missing-closing-delimiter"
  | "missing-colon"
  | "missing-comma"
  | "single-quote-delimiters"
  | "trailing-comma";

export type LexemeKind = "{" | "}" | "[" | "]" | ":" | "," | "value";

export interface Lexeme {
  readonly kind: LexemeKind;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly isString: boolean;
  readonly isSingleQuoted: boolean;
  /** Only set when reading for diagnostics, which goes past broken values. */
  readonly isMalformed?: true;
}

export type LexemeProblem =
  | "bad-character"
  | "bad-number"
  | "bad-string"
  | "bad-word"
  | "unclosed-string";

type ReportProblem = (problem: LexemeProblem, offset: number) => void;

export interface Fix {
  readonly ruleId: SyntaxRepairRuleId;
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

export const MAX_MEANINGS = 4;
// More branches than this at one time means that the structure is unknown.
const MAX_STATES = 32;

/**
 * Whether JSON can hold this between double quotes. JSON.parse decides it: a
 * regular expression overflows the stack on a string of several megabytes.
 */
const isStringContent = (content: string): boolean => {
  try {
    JSON.parse(`"${content}"`);
    return true;
  } catch {
    return false;
  }
};

/** For places where the grammar already guarantees the value. */
const present = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) {
    throw new Error("Repair scan lost its place.");
  }
  return value;
};

/**
 * Groups quotes and content into one value. Returns null when a token is
 * malformed: no fix may work around it. With `report`, a malformed token is
 * reported and read as a value instead, so that later errors can be located.
 */
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
): readonly Lexeme[] | null;
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
  report: ReportProblem,
): readonly Lexeme[];
export function readLexemes(
  input: string,
  tokens: Iterable<RepairToken>,
  report?: ReportProblem,
): readonly Lexeme[] | null {
  const lexemes: Lexeme[] = [];

  /** Scalars that touch a broken one, such as "@bad", are one broken value. */
  const addScalar = (start: number, end: number, problem: LexemeProblem | null) => {
    const last = lexemes.at(-1);
    const isTouching =
      report !== undefined &&
      last?.kind === "value" &&
      !last.isString &&
      last.endOffset === start &&
      (problem !== null || last.isMalformed === true);

    if (problem !== null && !(isTouching && last.isMalformed === true)) {
      report?.(problem, isTouching ? last.startOffset : start);
    }

    const lexeme = valueLexeme(
      isTouching ? last.startOffset : start,
      end,
      false,
      false,
    );
    const isMalformed = problem !== null || isTouching;
    if (isTouching) lexemes.pop();
    lexemes.push(isMalformed ? { ...lexeme, isMalformed: true } : lexeme);
  };

  const rest = tokens[Symbol.iterator]() as Iterator<RepairToken, undefined>;
  for (let read = rest.next(); read.done !== true; read = rest.next()) {
    const token = read.value;

    if (token.kind !== "syntax") {
      const isBroken = token.kind === "invalid" || token.kind === "unknown";
      if (isBroken && report === undefined) {
        return null;
      }
      addScalar(
        token.startOffset,
        token.endOffset,
        isBroken ? wordProblem(token.kind, token.source) : null,
      );
      continue;
    }

    if (token.source !== '"' && token.source !== "'") {
      lexemes.push({
        endOffset: token.endOffset,
        isSingleQuoted: false,
        isString: false,
        kind: token.source as LexemeKind,
        startOffset: token.startOffset,
      });
      continue;
    }

    const content = present(rest.next().value);
    const isClosed = content.kind === "string";
    const isSound = isClosed && isStringContent(content.source);
    if (!isSound && report === undefined) {
      return null;
    }
    const lexeme = valueLexeme(
      token.startOffset,
      // An unclosed string has no closing quote to step over.
      content.endOffset + (isClosed ? 1 : 0),
      true,
      input[token.startOffset] === "'",
    );
    if (isSound) {
      lexemes.push(lexeme);
    } else {
      report?.(isClosed ? "bad-string" : "unclosed-string", token.startOffset);
      lexemes.push({ ...lexeme, isMalformed: true });
    }
    // The closing quote says nothing more.
    if (isClosed) rest.next();
  }

  return lexemes;
}

const wordProblem = (kind: "invalid" | "unknown", source: string): LexemeProblem => {
  if (kind === "unknown") return "bad-character";
  return /^[-+.\d]/u.test(source) ? "bad-number" : "bad-word";
};

const valueLexeme = (
  startOffset: number,
  endOffset: number,
  isString: boolean,
  isSingleQuoted: boolean,
): Lexeme => ({
  endOffset,
  isSingleQuoted,
  isString,
  kind: "value",
  startOffset,
});

export const quoteFixes = (lexeme: Lexeme): readonly Fix[] =>
  lexeme.isSingleQuoted
    ? [lexeme.startOffset, lexeme.endOffset - 1].map((offset) => ({
        endOffset: offset + 1,
        replacement: '"',
        ruleId: "single-quote-delimiters" as const,
        startOffset: offset,
      }))
    : [];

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

export const scanRepairs = (input: string, lexemes: readonly Lexeme[]): ScanResult =>
  createScan(input, lexemes).meanings();

/**
 * Only the pass without branches, for eligibility: the first fix it needs, or
 * null when no fix is needed or the grammar cannot be followed.
 */
export const findFirstFix = (input: string, lexemes: readonly Lexeme[]): Fix | null =>
  createScan(input, lexemes).firstFix();

export const createScan = (input: string, lexemes: readonly Lexeme[]) => {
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

  const withFixes = (state: State, ...fixes: readonly Fix[]): State =>
    fixes.length === 0
      ? state
      : {
          ...state,
          paths: state.paths.map((path) =>
            fixes.reduce<Path>((previous, fix) => ({ fix, previous }), path),
          ),
        };

  /** Reads one lexeme. Null when this state cannot take it. */
  const step = (state: State, index: number): State | null => {
    const lexeme = present(lexemes[index]);
    const previous = lexemes[index - 1];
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
        withFixes(state, {
          endOffset: present(previous).endOffset,
          replacement: "",
          ruleId: "trailing-comma",
          startOffset: present(previous).startOffset,
        }),
      );
    const insert = (ruleId: SyntaxRepairRuleId, replacement: string): Fix => ({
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
        if (kind === "value") {
          return { ...withFixes(state, ...quoteFixes(lexeme)), expect: "after-value" };
        }
        if (kind !== "]" || stack.opener !== "[") return null;
        if (expect === "first-item") return close(state);
        return previous?.kind === "," ? dropTrailingComma() : null;

      case "first-key":
      case "key":
        if (kind === "value" && lexeme.isString) {
          return { ...withFixes(state, ...quoteFixes(lexeme)), expect: "colon" };
        }
        if (kind !== "}") return null;
        return expect === "first-key" ? close(state) : dropTrailingComma();

      case "colon": {
        if (kind === ":") return { ...state, expect: "value" };
        if (!isValueStart || isGlued) return null;
        const colon = withFixes(state, insert("missing-colon", ":"));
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
        const isKey = lexeme.isString && lexemes[index + 1]?.kind === ":";
        if (isObject ? !isKey : isGlued) return null;
        const comma = withFixes(state, insert("missing-comma", ","));
        return step({ ...comma, expect: isObject ? "key" : "value" }, index);
      }
    }
  };

  /** A comma, present or missing, with a later value behind it. */
  const isSeparator = (state: State, index: number): boolean => {
    const kind = lexemes[index]?.kind;
    const next = lexemes[index + 1]?.kind;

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
    if (maxClosed === 0 || !isSeparator(state, index)) return found;

    const offset = present(lexemes[index - 1]).endOffset;
    let { stack } = state;
    let closers = "";
    while (closers.length < maxClosed && stack.depth > 1) {
      closers += stack.opener === "{" ? "}" : "]";
      stack = present(stack.parent);
      found.push(
        withFixes(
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
      if (
        states.length === 1 &&
        only !== undefined &&
        (maxClosed === 0 || !isSeparator(only, index))
      ) {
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
      : withFixes(state, {
          endOffset: input.length,
          replacement: closers,
          ruleId: "missing-closing-delimiter",
          startOffset: input.length,
        });
  };

  // Without branches: it also tells how many closers the end is missing.
  const runPlain = (): State | null => {
    const states = run(0);
    return states === "too-many" ? null : (states[0] ?? null);
  };

  const start: State = { expect: "value", paths: [null], stack: root };

  return {
    finish,
    start,
    step,
    firstFix(): Fix | null {
      const plain = runPlain();
      let node = plain === null ? null : (finish(plain).paths[0] ?? null);
      while (node !== null && node.previous !== null) node = node.previous;
      return node?.fix ?? null;
    },
    meanings(): ScanResult {
      const plain = runPlain();
      if (plain === null) return { kind: "none" };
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
