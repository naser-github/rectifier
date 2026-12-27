/** Says how each choice differs from the others: in where its closers stand. */
import type { Fix } from "./grammar";

// A run of closers can be as long as the input is deep.
const MAX_SHOWN_CLOSERS = 6;

/** The text that the user sees, and the place there of an offset in the input. */
export interface ShownText {
  readonly input: string;
  readonly offsetOf: (offset: number) => number;
}

/**
 * One short label for each choice. Every choice adds the same number of closers,
 * so each has at least one place that another choice does not have. Naming one
 * such place for each other choice is enough to tell them apart.
 */
export const labelChoices = (
  { input, offsetOf }: ShownText,
  choices: readonly (readonly Fix[])[],
): readonly string[] => {
  const shown = choices.map((own, index) => {
    const places = new Set<Fix>();
    choices.forEach((other, otherIndex) => {
      const place = index === otherIndex ? undefined : findDifference(own, other);
      if (place !== undefined) places.add(place);
    });
    return [...places].sort((first, second) => first.startOffset - second.startOffset);
  });
  const positionOf = findPositions(
    input,
    shown.flat().map((fix) => offsetOf(fix.startOffset)),
  );

  return shown.map((fixes) =>
    fixes
      .map(({ replacement, startOffset }) => {
        const offset = offsetOf(startOffset);
        const place =
          offset === input.length ? "at the end" : `at ${positionOf.get(offset) ?? ""}`;
        return `Add ${shorten(replacement)} ${place}.`;
      })
      .join(" "),
  );
};

const isCloser = ({ ruleId }: Fix): boolean =>
  ruleId === "missing-closing-delimiter" || ruleId === "missing-inner-delimiter";

/**
 * The first run of closers that the other choice does not have. Both lists are in
 * the order of the text and can hold a million fixes, so they are read side by
 * side. One place has only one run, in front of any other fix there.
 */
const findDifference = (
  own: readonly Fix[],
  other: readonly Fix[],
): Fix | undefined => {
  let at = 0;
  for (const fix of own) {
    if (!isCloser(fix)) continue;
    while ((other[at]?.startOffset ?? Infinity) < fix.startOffset) at += 1;
    const same = other[at];
    if (
      same === undefined ||
      !isCloser(same) ||
      same.startOffset !== fix.startOffset ||
      same.replacement !== fix.replacement
    ) {
      return fix;
    }
  }
  return undefined;
};

const shorten = (closers: string): string =>
  closers.length > MAX_SHOWN_CLOSERS
    ? `${closers.slice(0, MAX_SHOWN_CLOSERS)}… (${String(closers.length)})`
    : closers;

/** The line and column of each offset, in one pass over the text. */
const findPositions = (
  input: string,
  offsets: readonly number[],
): ReadonlyMap<number, string> => {
  const positions = new Map<number, string>();
  let line = 1;
  let lineStart = 0;
  let at = 0;

  for (const offset of [...offsets].sort((first, second) => first - second)) {
    for (; at < offset; at += 1) {
      const char = input[at];
      if (char === "\n" || (char === "\r" && input[at + 1] !== "\n")) {
        line += 1;
        lineStart = at + 1;
      }
    }
    positions.set(
      offset,
      `line ${String(line)}, column ${String(offset - lineStart + 1)}`,
    );
  }
  return positions;
};
