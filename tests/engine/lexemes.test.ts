import { describe, expect, it } from "vitest";

import {
  createLexemeStore,
  type Lexeme,
  type LexemeKind,
  type LexemeProblem,
} from "../../src/engine/repair/lexemes";

const lexeme = (changes: Partial<Lexeme> = {}): Lexeme => ({
  endOffset: 9,
  isEndUnknown: false,
  isSingleQuoted: false,
  isString: false,
  kind: "value",
  problem: undefined,
  startOffset: 3,
  ...changes,
});

const KINDS: readonly LexemeKind[] = ["{", "}", "[", "]", ":", ",", "=", ";", "value"];
const PROBLEMS: readonly LexemeProblem[] = [
  "bad-character",
  "bad-number",
  "bad-string",
  "bad-word",
  "control-character",
  "inner-quote",
  "missing-line-quote",
  "no-such-word",
  "number-form",
  "other-quote",
  "python-word",
  "unclosed-string",
  "unquoted-name",
];
const FLAGS = [false, true];

describe("packed lexemes", () => {
  it("gives back every kind, problem and flag", () => {
    const all = [
      ...KINDS.map((kind) => lexeme({ kind })),
      ...[undefined, ...PROBLEMS].flatMap((problem) =>
        FLAGS.flatMap((isString) =>
          FLAGS.flatMap((isSingleQuoted) =>
            FLAGS.map((isEndUnknown) =>
              lexeme({ isEndUnknown, isSingleQuoted, isString, problem }),
            ),
          ),
        ),
      ),
    ].map((one, index) => ({
      ...one,
      endOffset: 2 ** 32 - 1 - index,
      startOffset: index,
    }));
    const store = createLexemeStore(all.length);
    for (const one of all) store.add(one);

    expect(store).toHaveLength(all.length);
    expect(all.map((_, index) => store.get(index))).toEqual(all);
    expect(all.map((_, index) => store.kindAt(index))).toEqual(
      all.map(({ kind }) => kind),
    );
  });

  it("has nothing outside the list", () => {
    const store = createLexemeStore(5);
    store.add(lexeme());

    for (const index of [-1, 1, 5]) {
      expect(store.get(index)).toBeUndefined();
      expect(store.kindAt(index)).toBeUndefined();
    }
  });

  it("keeps a list longer than one block", () => {
    const length = 140_000;
    const store = createLexemeStore(length);
    for (let index = 0; index < length; index += 1) {
      store.add(lexeme({ endOffset: index + 1, startOffset: index }));
    }

    for (const index of [0, 65_535, 65_536, 131_071, 131_072, length - 1]) {
      expect(store.get(index)).toEqual(
        lexeme({ endOffset: index + 1, startOffset: index }),
      );
    }
    expect(store.get(length)).toBeUndefined();
  });

  it("replaces the last one", () => {
    const store = createLexemeStore(2);
    store.add(lexeme({ isSingleQuoted: true, kind: "[" }));
    store.add(lexeme({ isString: true, problem: "bad-string" }));
    store.replaceLast(lexeme({ endOffset: 12 }));

    expect(store).toHaveLength(2);
    expect(store.get(0)).toEqual(lexeme({ isSingleQuoted: true, kind: "[" }));
    expect(store.get(1)).toEqual(lexeme({ endOffset: 12 }));
  });

  it("never loses one without saying so", () => {
    const store = createLexemeStore(1);

    expect(() => {
      store.replaceLast(lexeme());
    }).toThrow();
    store.add(lexeme());
    expect(() => {
      store.add(lexeme());
    }).toThrow();
  });
});
