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
import type { LexemeKind, LexemeList } from "./lexemes";
import { present } from "./scan";
import { endsInTextBefore, firstInText } from "./textEdges";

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
  /** One place for each `childPlace`, because a large input asks for it a million times. */
  readonly children: (Stack | undefined)[];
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
  /** `{"age:" 30}`: what is missing may stand just inside the quotes. */
  | "closer-in-text"
  | "colon-in-text"
  | "comma-in-text"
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

export const isValueStart = (kind: LexemeKind | undefined): boolean =>
  kind === "value" || kind === "{" || kind === "[";

/**
 * Only a string with its own colon is surely the name of a property, wherever it
 * stands. A bare name needs a comma or a brace in front of it as well: in
 * `{size: 10 px: 2}` it may belong to the value, and `{a: 1; b: 2}` may be code.
 */
export const isNameAt = (lexemes: LexemeList, index: number): boolean => {
  const next = lexemes.kindAt(index + 1);
  return (next === ":" || next === "=") && lexemes.isStringAt(index);
};

/** A word in the form of a name, with its own colon. */
export const isBareNameAt = (lexemes: LexemeList, index: number): boolean =>
  lexemes.problemAt(index) === "unquoted-name";

const isName = (lexemes: LexemeList, index: number): boolean =>
  lexemes.isStringAt(index) || isBareNameAt(lexemes, index);

const isNumberForm = (lexemes: LexemeList, index: number): boolean =>
  lexemes.problemAt(index) === "number-form";

/** The index of the first lexeme that is not a comma. */
export const endOfCommas = (lexemes: LexemeList, start: number): number => {
  let index = start;
  while (lexemes.kindAt(index) === ",") index += 1;
  return index;
};

const SEPARATOR_PLACES: Readonly<Record<Separators, number>> = {
  both: 3,
  comma: 1,
  none: 0,
  semicolon: 2,
};

/** An own number for each shape of a container inside the same parent. */
const childPlace = (
  opener: Opener,
  separators: Separators,
  hasUnclearText: boolean,
): number =>
  (opener === "{" ? 8 : 0) + SEPARATOR_PLACES[separators] + (hasUnclearText ? 4 : 0);

export type Grammar = ReturnType<typeof createGrammar>;

export const createGrammar = (input: string, lexemes: LexemeList) => {
  const root: Stack = {
    children: [],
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
    const place = childPlace(opener, separators, hasUnclearText);
    let child = parent.children[place];
    if (child === undefined) {
      child = {
        children: [],
        depth: parent.depth + 1,
        hasUnclearText,
        objects: parent.objects + (opener === "{" ? 1 : 0),
        opener,
        outerList: parent.opener === "[" ? parent : parent.outerList,
        outerObject: parent.opener === "{" ? parent : parent.outerObject,
        parent,
        separators,
      };
      parent.children[place] = child;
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

  /** Two scalars with nothing between them may be one broken value. */
  const isGlued = (index: number): boolean =>
    lexemes.kindAt(index) === "value" &&
    lexemes.kindAt(index - 1) === "value" &&
    lexemes.endAt(index - 1) === lexemes.startAt(index);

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

  const replace = (ruleId: ScanRuleId, index: number, replacement: string): Fix => ({
    endOffset: lexemes.endAt(index),
    replacement,
    ruleId,
    startOffset: lexemes.startAt(index),
  });

  /** Behind the lexeme in front of this index. */
  const insertBefore = (
    ruleId: ScanRuleId,
    index: number,
    replacement: string,
  ): Fix => {
    const offset = lexemes.endAt(index - 1);
    return { endOffset: offset, replacement, ruleId, startOffset: offset };
  };

  /** The place that was looked at last, and what stands in the texts beside it. */
  let seenPlace = -1;
  let isInTextBeside: Partial<Record<string, boolean>> = {};

  /**
   * Whether a text beside the place in front of this index has the character just
   * inside its quotes. Many branches can ask for one place, so it is found once.
   */
  const isInText = (char: string, index: number): boolean => {
    if (seenPlace !== index) {
      seenPlace = index;
      isInTextBeside = {};
    }
    return (isInTextBeside[char] ??=
      endsInTextBefore(input, lexemes.endAt(index - 1), char) ||
      (lexemes.isStringAt(index) &&
        firstInText(input, lexemes.startAt(index)) === char));
  };

  /** Whether one of the closers that `target` needs there may stand in a text. */
  const isCloserInText = (stack: Stack, target: Stack, index: number): boolean => {
    const objects = stack.objects - target.objects;
    const lists = stack.depth - target.depth - objects;
    return (objects > 0 && isInText("}", index)) || (lists > 0 && isInText("]", index));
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

  /**
   * In doubt when a list that lacks its closer may have ended in front of its unclear
   * text, or when the closer may stand in a text.
   */
  const beforeClosing = (state: State, target: Stack, index: number): State => {
    for (let open = state.stack; open !== target; open = present(open.parent)) {
      if (open.hasUnclearText) return inDoubt(state);
    }
    return isCloserInText(state.stack, target, index)
      ? inDoubt(state, "closer-in-text")
      : state;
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
      ...beforeClosing(state, target, index),
      addedBraces: state.addedBraces + objects,
      addedBrackets: state.addedBrackets + stack.depth - target.depth - objects,
      stack: target,
    };
    return closed.paths === "many"
      ? closed
      : withFix(closed, insertBefore(ruleId, index, closersOf(stack, target)));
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
  const takeUnclearText = (state: State, index: number): State => {
    const { stack } = state;
    const taken = goTo(state, "after-value");
    if (stack.opener === "{" && lexemes.kindAt(index - 1) === ":") return taken;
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
    const { expect, stack } = state;
    const kind = present(lexemes.kindAt(index));

    switch (expect) {
      case "value":
      case "first-item":
        if (kind === "value") {
          const problem = lexemes.problemAt(index);
          if (problem === "unclear-text") return takeUnclearText(state, index);
          const taken = goTo(state, "after-value");
          return problem === "unquoted-name" ? inDoubt(taken, "misplaced-name") : taken;
        }
        if (kind === "{") return goTo(state, "first-key", childOf(stack, kind, "none"));
        if (kind === "[")
          return goTo(state, "first-item", childOf(stack, kind, "none"));
        if (expect === "first-item") return kind === "]" ? close(state) : null;
        // Only a list goes on behind a comma. The error list also steps over a comma
        // that no value precedes, as at the start or behind a colon.
        if (stack.opener !== "[") return null;
        if (lexemes.kindAt(index - 1) !== ",") return null;
        if (kind === ",") return inDoubt(state);
        if (kind === "]") {
          return close(withFix(state, replace("trailing-comma", index - 1, "")));
        }
        return kind === "}" ? closeBehindComma(state, kind, index) : null;

      case "first-key":
      case "key":
        if (kind === "value") {
          if (!isName(lexemes, index)) return null;
          const named = goTo(state, "colon");
          return lexemes.problemAt(index) === "unclear-text" ? inDoubt(named) : named;
        }
        if (expect === "first-key") return kind === "}" ? close(state) : null;
        if (lexemes.kindAt(index - 1) !== ",") return null;
        if (kind === ",") return withFix(state, replace("extra-comma", index, ""));
        if (kind === "}") {
          // The first of several commas is dropped where it stands.
          return lexemes.kindAt(index - 2) === ","
            ? close(state)
            : close(withFix(state, replace("trailing-comma", index - 1, "")));
        }
        return kind === "]" ? closeBehindComma(state, kind, index) : null;

      case "colon": {
        if (kind === ":") return goTo(state, "value");
        if (kind === "=") {
          return goTo(withFix(state, replace("wrong-colon", index, ":")), "value");
        }
        if (!isValueStart(kind) || isGlued(index)) return null;
        const colon = withFix(state, insertBefore("missing-colon", index, ":"));
        return step(
          goTo(isInText(":", index) ? inDoubt(colon, "colon-in-text") : colon, "value"),
          index,
        );
      }

      case "after-value": {
        if (stack.opener === null) {
          return kind === ";" && index === lexemes.length - 1
            ? withFix(state, replace("final-semicolon", index, ""))
            : null;
        }
        const isObject = stack.opener === "{";

        if (kind === ",") {
          if (!isObject) return separate(state, "comma");
          const isDropped =
            lexemes.kindAt(index + 1) === "," &&
            lexemes.kindAt(endOfCommas(lexemes, index)) === "}";
          return goTo(
            isDropped ? withFix(state, replace("trailing-comma", index, "")) : state,
            "key",
          );
        }
        if (kind === ";") {
          const isBetween = isObject
            ? isNameAt(lexemes, index + 1)
            : isValueStart(lexemes.kindAt(index + 1));
          if (!isBetween) return null;
          const comma = withFix(state, replace("wrong-comma", index, ","));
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
          return isName(lexemes, index) ? inDoubt(goTo(state, "colon")) : null;
        }
        // Nothing proves a comma between two touching items.
        if (!isObject && isGlued(index)) return null;
        const fixed = withFix(state, insertBefore("missing-comma", index, ","));
        const comma =
          isNumberForm(lexemes, index) || isNumberForm(lexemes, index - 1)
            ? inDoubt(fixed, "beside-number")
            : isInText(",", index)
              ? inDoubt(fixed, "comma-in-text")
              : fixed;
        return step(isObject ? goTo(comma, "key") : separate(comma, "comma"), index);
      }
    }
  };

  /**
   * The index that this state can go on at without a step. In a list, a value and its
   * comma change nothing, and a large list has millions of them.
   */
  const skipItems = ({ expect, stack }: State, index: number): number =>
    expect === "value" && stack.opener === "[" && stack.separators === "comma"
      ? lexemes.endOfScalarItems(index)
      : index;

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
      : withFix(beforeClosing(state, root, lexemes.length), {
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

  return {
    canCloseTo,
    closeTo,
    finish,
    inDoubt,
    isCloserInText,
    skipItems,
    start,
    step,
  };
};

/** The closers of the containers from `stack` out to `target`, without its own. */
const closersOf = (stack: Stack, target: Stack): string => {
  const closers: string[] = [];
  for (let open = stack; open !== target; open = present(open.parent)) {
    closers.push(open.opener === "{" ? "}" : "]");
  }
  return closers.join("");
};
