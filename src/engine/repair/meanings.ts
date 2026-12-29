/**
 * Finds every meaning that an input can have with the fixes of `grammar.ts`.
 *
 * One pass adds a closer only where the input proves that it is missing: in front
 * of an outer closer, or at the end. But each such closer may belong earlier, in
 * front of a later value. So when closers are missing, a second pass follows each
 * of those places as well, and a repair is only called safe when a single meaning
 * is left.
 */
import type { Expect, Fix, Grammar, Path, Separators, Stack, State } from "./grammar";
import {
  createGrammar,
  endOfCommas,
  isBareNameAt,
  isNameAt,
  isValueStart,
} from "./grammar";
import type { LexemeList } from "./lexemes";

export type Meanings =
  /** One list of fixes, in document order, per possible meaning. */
  | { readonly kind: "found"; readonly paths: readonly (readonly Fix[])[] }
  /** Another reading needs a guess, so no meaning is certain. */
  | { readonly kind: "none" }
  /** A closer can belong in more places than are worth offering. */
  | { readonly kind: "too-many" };

export type PlainScan =
  | { readonly isFollowed: true; readonly state: State }
  | PlainStop;

/** The grammar cannot be followed past the lexeme at this index. */
export interface PlainStop {
  readonly isFollowed: false;
  readonly stoppedAt: number;
  readonly expect: Expect;
  readonly hasFixes: boolean;
}

export const MAX_MEANINGS = 4;
// More branches than this at one time means that the structure is unknown.
const MAX_STATES = 32;
/**
 * How many steps the branches may take together, so that a long input cannot take
 * minutes. An input with this many was unclear all along.
 */
const MAX_BRANCH_STEPS = 20_000_000;

/** The pass without branches. It is enough to know whether a repair may exist. */
export const scanPlain = (input: string, lexemes: LexemeList): PlainScan => {
  const { finish, skipItems, start, step } = createGrammar(input, lexemes);
  let state = start;
  const stopAt = (stoppedAt: number): PlainStop => ({
    expect: state.expect,
    hasFixes: state.paths !== start.paths,
    isFollowed: false,
    stoppedAt,
  });

  for (let index = 0; index < lexemes.length; index += 1) {
    index = skipItems(state, index);
    if (index === lexemes.length) break;
    const next = step(state, index);
    if (next?.doubt !== null) return stopAt(index);
    state = next;
  }
  // An input that ends inside a value, a key or an empty container is not done.
  const finished = state.expect === "after-value" ? finish(state) : null;
  return finished?.doubt === null
    ? { isFollowed: true, state: finished }
    : stopAt(lexemes.length);
};

/**
 * Whether the input can be read when a guess is allowed, as in `[1 +2]`. No repair
 * offers that, but it is a meaning that the input can have.
 */
export const canBeGuessed = (input: string, lexemes: LexemeList): boolean => {
  const { start, step } = createGrammar(input, lexemes);
  let state: State | null = start;
  for (let index = 0; index < lexemes.length && state !== null; index += 1) {
    state = step(state, index);
  }
  return state?.expect === "after-value";
};

export const findFirstFix = ({ paths }: State): Fix | null => {
  let node: Path = paths === "many" ? null : (paths[0] ?? null);
  while (node?.previous) node = node.previous;
  return node?.fix ?? null;
};

/** Whether the input has the closer of every container. */
export const isClosed = ({ addedBraces, addedBrackets, stack }: State): boolean =>
  addedBraces + addedBrackets + stack.depth === 0;

/** `plain` is the result of `scanPlain` for the same input. */
export const findMeanings = (
  input: string,
  lexemes: LexemeList,
  plain: State,
): Meanings => {
  // Every container has its closer, so none can be missing anywhere.
  if (isClosed(plain)) return toMeanings([plain]);

  const grammar = createGrammar(input, lexemes);
  const states = followAll(grammar, lexemes, grammar.start);
  return states === "too-many"
    ? { kind: "too-many" }
    : toMeanings(states.map(grammar.finish));
};

/**
 * Whether a reading that no repair may offer is among all meanings. It follows the
 * branches as the repair does, but gives no fixes. With too many branches no repair
 * is offered either. `plain` is without doubt.
 */
export const hasDoubtfulMeaning = (
  input: string,
  lexemes: LexemeList,
  plain: State,
): boolean => {
  if (isClosed(plain)) return false;

  const grammar = createGrammar(input, lexemes);
  // Without its fixes, a second way to the same place is dropped at once.
  const states = followAll(grammar, lexemes, { ...grammar.start, paths: "many" });
  return (
    states === "too-many" ||
    states.some((state) => grammar.finish(state).doubt !== null)
  );
};

const toMeanings = (states: readonly State[]): Meanings => {
  if (states.some((state) => state.doubt !== null)) return { kind: "none" };

  const paths: (readonly Fix[])[] = [];
  for (const state of states) {
    if (state.paths === "many") return { kind: "too-many" };
    for (const path of state.paths) paths.push(toList(path));
  }
  return paths.length > MAX_MEANINGS ? { kind: "too-many" } : { kind: "found", paths };
};

/** Where a closer can stand: in front of a separator and what comes behind it. */
interface Turn {
  readonly fitsList: boolean;
  readonly fitsObject: boolean;
  /** Several commas, so an item may be lost between them. */
  readonly hasExtraCommas: boolean;
  /** What stands there, or is missing there. */
  readonly separator: Separators;
}

const findTurn = (lexemes: LexemeList, index: number): Turn | null => {
  const kind = lexemes.kindAt(index);
  const next =
    kind === ","
      ? endOfCommas(lexemes, index)
      : kind === ";"
        ? index + 1
        : isValueStart(kind)
          ? index
          : null;
  if (next === null || !isValueStart(lexemes.kindAt(next))) return null;

  const isName = isNameAt(lexemes, next) || isBareNameAt(lexemes, next);
  return {
    fitsList: !isName,
    fitsObject:
      isName ||
      // The name of a property without its colon.
      (kind !== ";" &&
        isValueStart(lexemes.kindAt(next + 1)) &&
        lexemes.isStringAt(next)),
    hasExtraCommas: next > index + 1,
    separator: kind === ";" ? "semicolon" : "comma",
  };
};

/** The next container outwards that can take what comes behind the turn. */
const findOuter = (stack: Stack, { fitsList, fitsObject }: Turn): Stack | null => {
  if (fitsList && fitsObject) return stack.parent;
  return fitsList ? stack.outerList : stack.outerObject;
};

/** All states at the end of the input, each with the ways that lead to it. */
const followAll = (
  { canCloseTo, closeTo, inDoubt, isCloserInText, skipItems, step }: Grammar,
  lexemes: LexemeList,
  start: State,
): readonly State[] | "too-many" => {
  let states: readonly State[] = [start];
  let branchSteps = 0;

  for (let index = 0; index < lexemes.length && states.length > 0; index += 1) {
    const [only] = states;
    // Deeper, a closer may be missing in front of every item.
    if (states.length === 1 && only !== undefined && only.stack.depth < 2) {
      index = skipItems(only, index);
      if (index === lexemes.length) break;
    }
    if (states.length > 1) branchSteps += states.length;
    if (branchSteps > MAX_BRANCH_STEPS) return "too-many";

    const next: State[] = [];
    const take = (state: State): void => {
      const reached = step(state, index);
      if (reached === null) return;
      // Runs for each branch of each lexeme, so it makes no iterator.
      for (let same = 0; same < next.length; same += 1) {
        const other = next[same];
        if (other?.stack === reached.stack && other.expect === reached.expect) {
          next[same] = merge(other, reached);
          return;
        }
      }
      next.push(reached);
    };

    let turn: Turn | null | undefined;
    for (const state of states) {
      take(state);
      if (state.expect !== "after-value" || state.stack.depth < 2) continue;

      if (turn === undefined) turn = findTurn(lexemes, index);
      if (turn === null) continue;

      for (
        let outer = findOuter(state.stack, turn);
        outer !== null && outer.depth > 0 && canCloseTo(state, outer);
        outer = findOuter(outer, turn)
      ) {
        const isDoubtful =
          state.doubt !== null ||
          turn.hasExtraCommas ||
          isCloserInText(state.stack, outer, index);
        // That state goes on to all containers further out.
        if (isKnown(states, outer, turn.separator, isDoubtful)) break;
        const closed = closeTo(state, outer, index);
        take(turn.hasExtraCommas ? inDoubt(closed) : closed);
        if (next.length > MAX_STATES) return "too-many";
      }
    }
    states = next;
  }

  // An input that ends inside a value, a key or an empty container is not done.
  return states.filter((state) => state.expect === "after-value");
};

/**
 * Whether another state already stands in this container, and one more way to it
 * would change nothing. A list that had no separator yet takes this one.
 */
const isKnown = (
  states: readonly State[],
  { hasUnclearText, opener, parent, separators }: Stack,
  separator: Separators,
  isDoubtful: boolean,
): boolean =>
  states.some(
    ({ doubt, expect, paths, stack }) =>
      paths === "many" &&
      stack.parent === parent &&
      stack.opener === opener &&
      stack.hasUnclearText === hasUnclearText &&
      (stack.separators === separators ||
        (separators === "none" && stack.separators === separator)) &&
      expect === "after-value" &&
      (!isDoubtful || doubt !== null),
  );

const merge = (first: State, second: State): State => ({
  ...first,
  doubt: first.doubt ?? second.doubt,
  paths:
    first.paths === "many" ||
    second.paths === "many" ||
    first.paths.length + second.paths.length > MAX_MEANINGS
      ? "many"
      : [...first.paths, ...second.paths],
});

const toList = (path: Path): readonly Fix[] => {
  const fixes: Fix[] = [];
  for (let node = path; node !== null; node = node.previous) {
    fixes.push(node.fix);
  }
  return fixes.reverse();
};
