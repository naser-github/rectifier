/**
 * JSON grammar with a small set of allowed fixes, one lexeme at a time:
 *
 * - a missing comma or colon, and `;`, `=` or `=>` in its place
 * - a trailing comma, and extra commas behind a property
 * - a closer that is missing in front of the closer of an outer container
 * - one semicolon behind the whole document
 *
 * It also knows input that can be read, but only with a guess, such as a list
 * with an item too few. That reading goes on "in doubt". It is never offered, but
 * as long as it is possible no other reading is the only one.
 */
import type { Lexeme, LexemeKind, LexemeList } from "./lexemes";
import { present } from "./scan";

export type ScanRuleId =
  | "extra-comma"
  | "final-semicolon"
  | "missing-closing-delimiter"
  | "missing-colon"
  | "missing-comma"
  | "missing-inner-delimiter"
  | "trailing-comma"
  | "wrong-colon"
  | "wrong-comma";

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

export type Path = FixList | null;

type Opener = "{" | "[";
type Closer = "}" | "]";

/** How the items of a list are separated so far. A missing comma is a comma. */
export type Separators = "none" | "comma" | "semicolon" | "both";

/** The open containers. Equal shapes are the same object, so states can merge. */
export interface Stack {
  readonly depth: number;
  readonly opener: Opener | null;
  readonly parent: Stack | null;
  /** The nearest object and list around this container. */
  readonly outerObject: Stack | null;
  readonly outerList: Stack | null;
  /** How many of the open containers are objects. The rest are lists. */
  readonly objects: number;
  /** Always "none" for an object, where each property proves its separator. */
  readonly separators: Separators;
  /** A list with an unclear text, which only the brackets of the input make an item. */
  readonly hasUnclearText: boolean;
  readonly children: Map<string, Stack>;
}

export type Expect =
  | "value"
  | "first-item"
  | "first-key"
  | "key"
  | "colon"
  | "after-value";

export type Doubt =
  /** `[1 +2]`: a missing comma, or a sum, or one number in two parts. */
  | "beside-number"
  /** A bare name in the place of a value, as in `{"a": b: 1}`. */
  | "misplaced-name"
  /** `[1,5;2,5]`: the commas may belong to the numbers. */
  | "two-separators"
  | "unclear";

export interface State {
  readonly stack: Stack;
  readonly expect: Expect;
  /** One for each way to get here, or "many" when they are not worth keeping. */
  readonly paths: readonly Path[] | "many";
  readonly doubt: Doubt | null;
  /** The closers that were added so far. */
  readonly addedBraces: number;
  readonly addedBrackets: number;
}

/** All that a step has to know about one lexeme. */
interface Place {
  readonly index: number;
  readonly lexeme: Lexeme;
  readonly previous: Lexeme | undefined;
  /** Two scalars with nothing between them may be one broken value. */
  readonly isGlued: boolean;
}

export const isValueStart = (kind: LexemeKind | undefined): boolean =>
  kind === "value" || kind === "{" || kind === "[";

/**
 * Only a string with its own colon is surely the name of a property, wherever it
 * stands. A bare name needs a comma or a brace in front of it as well: in
 * `{size: 10 px: 2}` it may belong to the value, and `{a: 1; b: 2}` may be code.
 */
export const isNameAt = (lexemes: LexemeList, index: number): boolean => {
  const next = lexemes.kindAt(index + 1);
  return (next === ":" || next === "=") && lexemes.get(index)?.isString === true;
};

/** A word in the form of a name, with its own colon. */
export const isBareNameAt = (lexemes: LexemeList, index: number): boolean =>
  lexemes.get(index)?.problem === "unquoted-name";

const isName = ({ isString, problem }: Lexeme): boolean =>
  isString || problem === "unquoted-name";

const isNumberForm = (lexeme: Lexeme | undefined): boolean =>
  lexeme?.problem === "number-form";

/** The index of the first lexeme that is not a comma. */
export const endOfCommas = (lexemes: LexemeList, start: number): number => {
  let index = start;
  while (lexemes.kindAt(index) === ",") index += 1;
  return index;
};

export type Grammar = ReturnType<typeof createGrammar>;

export const createGrammar = (input: string, lexemes: LexemeList) => {
  const root: Stack = {
    children: new Map(),
    depth: 0,
    hasUnclearText: false,
    objects: 0,
    opener: null,
    outerList: null,
    outerObject: null,
    parent: null,
    separators: "none",
  };

  const childOf = (
    parent: Stack,
    opener: Opener,
    separators: Separators,
    hasUnclearText = false,
  ): Stack => {
    const key = opener + separators + (hasUnclearText ? "!" : "");
    let child = parent.children.get(key);
    if (child === undefined) {
      child = {
        children: new Map(),
        depth: parent.depth + 1,
        hasUnclearText,
        objects: parent.objects + (opener === "{" ? 1 : 0),
        opener,
        outerList: parent.opener === "[" ? parent : parent.outerList,
        outerObject: parent.opener === "{" ? parent : parent.outerObject,
        parent,
        separators,
      };
      parent.children.set(key, child);
    }
    return child;
  };

  /** How many closers of each kind the whole input lacks. Counted when needed. */
  let missing: { readonly braces: number; readonly brackets: number } | null = null;
  const countMissing = () => {
    if (missing !== null) return missing;
    let braces = 0;
    let brackets = 0;
    for (let index = 0; index < lexemes.length; index += 1) {
      const kind = lexemes.kindAt(index);
      if (kind === "{") braces += 1;
      else if (kind === "}") braces -= 1;
      else if (kind === "[") brackets += 1;
      else if (kind === "]") brackets -= 1;
    }
    missing = { braces, brackets };
    return missing;
  };

  let place: Place | null = null;
  const placeAt = (index: number): Place => {
    if (place?.index === index) return place;
    const lexeme = present(lexemes.get(index));
    const previous = place?.index === index - 1 ? place.lexeme : lexemes.get(index - 1);
    place = {
      index,
      isGlued:
        lexeme.kind === "value" &&
        previous?.kind === "value" &&
        previous.endOffset === lexeme.startOffset,
      lexeme,
      previous,
    };
    return place;
  };

  const goTo = (state: State, expect: Expect, stack = state.stack): State => ({
    addedBraces: state.addedBraces,
    addedBrackets: state.addedBrackets,
    doubt: state.doubt,
    expect,
    paths: state.paths,
    stack,
  });

  const withFix = (state: State, fix: Fix): State =>
    state.paths === "many"
      ? state
      : { ...state, paths: state.paths.map((previous) => ({ fix, previous })) };

  const inDoubt = (state: State, doubt: Doubt = "unclear"): State => ({
    ...state,
    doubt: state.doubt ?? doubt,
    paths: "many",
  });

  const replace = (
    ruleId: ScanRuleId,
    { endOffset, startOffset }: Lexeme,
    replacement: string,
  ): Fix => ({ endOffset, replacement, ruleId, startOffset });

  const insertAfter = (
    ruleId: ScanRuleId,
    previous: Lexeme | undefined,
    replacement: string,
  ): Fix => {
    const offset = present(previous).endOffset;
    return { endOffset: offset, replacement, ruleId, startOffset: offset };
  };

  /** Closes the innermost container with a closer that the input has. */
  const close = (state: State): State =>
    goTo(state, "after-value", present(state.stack.parent));

  /** Whether the input lacks the closers of all containers inside `target`. */
  const canCloseTo = ({ addedBraces, addedBrackets, stack }: State, target: Stack) => {
    const { braces, brackets } = countMissing();
    const objects = stack.objects - target.objects;
    const lists = stack.depth - target.depth - objects;
    return (
      (objects === 0 || addedBraces + objects <= braces) &&
      (lists === 0 || addedBrackets + lists <= brackets)
    );
  };

  /** A list that lacks its closer may have ended in front of its unclear text. */
  const withoutUnclearLists = (state: State, target: Stack): State => {
    for (let open = state.stack; open !== target; open = present(open.parent)) {
      if (open.hasUnclearText) return inDoubt(state);
    }
    return state;
  };

  /** Adds the closers of all containers inside `target`, behind the last lexeme. */
  const closeTo = (
    state: State,
    target: Stack,
    index: number,
    ruleId: ScanRuleId = "missing-closing-delimiter",
  ): State => {
    const { stack } = state;
    const objects = stack.objects - target.objects;
    const closed: State = {
      ...withoutUnclearLists(state, target),
      addedBraces: state.addedBraces + objects,
      addedBrackets: state.addedBrackets + stack.depth - target.depth - objects,
      stack: target,
    };
    return closed.paths === "many"
      ? closed
      : withFix(
          closed,
          insertAfter(ruleId, placeAt(index).previous, closersOf(stack, target)),
        );
  };

  /** Takes a closer of an outer container, when the inner ones may lack theirs. */
  const closeOuter = (state: State, closer: Closer, index: number): State | null => {
    const { outerList, outerObject } = state.stack;
    const target = closer === "}" ? outerObject : outerList;
    return target === null || !canCloseTo(state, target)
      ? null
      : close(closeTo(state, target, index, "missing-inner-delimiter"));
  };

  /** Goes on to the next item of a list. */
  const separate = (state: State, separator: "comma" | "semicolon"): State => {
    const { stack } = state;
    const before = stack.separators;
    const after = before === "none" || before === separator ? separator : "both";
    if (before === after && separator === "comma") return goTo(state, "value");

    const next = goTo(
      state,
      "value",
      before === after
        ? stack
        : childOf(present(stack.parent), "[", after, stack.hasUnclearText),
    );
    return after === "both" ? inDoubt(next, "two-separators") : next;
  };

  /**
   * Takes a text that may hold a whole property, such as `"age: 5`. It is surely a value
   * only behind the colon of a name, as an item of a list, or alone in the input. The
   * list must have both of its own brackets, which is known when it is closed.
   */
  const takeUnclearText = (state: State, previous: Lexeme | undefined): State => {
    const { stack } = state;
    const taken = goTo(state, "after-value");
    if (stack.opener === "{" && previous?.kind === ":") return taken;
    if (stack.opener === "[") {
      return stack.hasUnclearText
        ? taken
        : {
            ...taken,
            stack: childOf(present(stack.parent), "[", stack.separators, true),
          };
    }
    return lexemes.length === 1 ? taken : inDoubt(taken);
  };

  /** Reads one lexeme. Null when this state cannot take it. */
  const step = (state: State, index: number): State | null => {
    const { isGlued, lexeme, previous } = placeAt(index);
    const { expect, stack } = state;
    const { kind } = lexeme;

    switch (expect) {
      case "value":
      case "first-item":
        if (kind === "value") {
          if (lexeme.problem === "unclear-text")
            return takeUnclearText(state, previous);
          const taken = goTo(state, "after-value");
          return lexeme.problem === "unquoted-name"
            ? inDoubt(taken, "misplaced-name")
            : taken;
        }
        if (kind === "{") return goTo(state, "first-key", childOf(stack, kind, "none"));
        if (kind === "[")
          return goTo(state, "first-item", childOf(stack, kind, "none"));
        if (expect === "first-item") return kind === "]" ? close(state) : null;
        // Only a list goes on behind a comma. The error list also steps over a comma
        // that no value precedes, as at the start or behind a colon.
        if (stack.opener !== "[") return null;
        if (previous?.kind !== ",") return null;
        if (kind === ",") return inDoubt(state);
        if (kind === "]") {
          return close(withFix(state, replace("trailing-comma", previous, "")));
        }
        return kind === "}" ? closeBehindComma(state, kind, index) : null;

      case "first-key":
      case "key":
        if (kind === "value") {
          if (!isName(lexeme)) return null;
          const named = goTo(state, "colon");
          return lexeme.problem === "unclear-text" ? inDoubt(named) : named;
        }
        if (expect === "first-key") return kind === "}" ? close(state) : null;
        if (previous?.kind !== ",") return null;
        if (kind === ",") return withFix(state, replace("extra-comma", lexeme, ""));
        if (kind === "}") {
          // The first of several commas is dropped where it stands.
          return lexemes.kindAt(index - 2) === ","
            ? close(state)
            : close(withFix(state, replace("trailing-comma", previous, "")));
        }
        return kind === "]" ? closeBehindComma(state, kind, index) : null;

      case "colon": {
        if (kind === ":") return goTo(state, "value");
        if (kind === "=") {
          return goTo(withFix(state, replace("wrong-colon", lexeme, ":")), "value");
        }
        if (!isValueStart(kind) || isGlued) return null;
        const colon = withFix(state, insertAfter("missing-colon", previous, ":"));
        return step(goTo(colon, "value"), index);
      }

      case "after-value": {
        if (stack.opener === null) {
          return kind === ";" && index === lexemes.length - 1
            ? withFix(state, replace("final-semicolon", lexeme, ""))
            : null;
        }
        const isObject = stack.opener === "{";

        if (kind === ",") {
          if (!isObject) return separate(state, "comma");
          const isDropped =
            lexemes.kindAt(index + 1) === "," &&
            lexemes.kindAt(endOfCommas(lexemes, index)) === "}";
          return goTo(
            isDropped ? withFix(state, replace("trailing-comma", lexeme, "")) : state,
            "key",
          );
        }
        if (kind === ";") {
          const isBetween = isObject
            ? isNameAt(lexemes, index + 1)
            : isValueStart(lexemes.kindAt(index + 1));
          if (!isBetween) return null;
          const comma = withFix(state, replace("wrong-comma", lexeme, ","));
          return isObject ? goTo(comma, "key") : separate(comma, "semicolon");
        }
        if (kind === "}" || kind === "]") {
          return (kind === "}") === isObject
            ? close(state)
            : closeOuter(state, kind, index);
        }
        if (!isValueStart(kind)) return null;

        if (isObject && !isNameAt(lexemes, index)) {
          // `"a":1 "b" 2` can lack both a comma and a colon. Nothing proves it.
          return isName(lexeme) ? inDoubt(goTo(state, "colon")) : null;
        }
        // Nothing proves a comma between two touching items.
        if (!isObject && isGlued) return null;
        const fixed = withFix(state, insertAfter("missing-comma", previous, ","));
        const comma =
          isNumberForm(lexeme) || isNumberForm(previous)
            ? inDoubt(fixed, "beside-number")
            : fixed;
        return step(isObject ? goTo(comma, "key") : separate(comma, "comma"), index);
      }
    }
  };

  /** `{"a":[1,}` lacks a closer, and perhaps the item that the comma announced. */
  const closeBehindComma = (
    state: State,
    closer: Closer,
    index: number,
  ): State | null => {
    const closed = closeOuter(state, closer, index);
    return closed === null ? null : inDoubt(closed);
  };

  /** Adds the closers that the end of the input is missing. */
  const finish = (state: State): State =>
    state.stack === root
      ? state
      : withFix(withoutUnclearLists(state, root), {
          endOffset: input.length,
          replacement: closersOf(state.stack, root),
          ruleId: "missing-closing-delimiter",
          startOffset: input.length,
        });

  const start: State = {
    addedBraces: 0,
    addedBrackets: 0,
    doubt: null,
    expect: "value",
    paths: [null],
    stack: root,
  };

  return { canCloseTo, closeTo, finish, inDoubt, start, step };
};

/** The closers of the containers from `stack` out to `target`, without its own. */
const closersOf = (stack: Stack, target: Stack): string => {
  const closers: string[] = [];
  for (let open = stack; open !== target; open = present(open.parent)) {
    closers.push(open.opener === "{" ? "}" : "]");
  }
  return closers.join("");
};
