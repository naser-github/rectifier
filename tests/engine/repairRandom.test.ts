// @vitest-environment node
/** Random mistakes in random documents. The seeds are fixed, so a failure comes back. */
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";

import type {
  RepairAnalysisResult,
  RepairAssumption,
  RepairCandidate,
  SyntaxEdit,
  SyntaxEditKind,
} from "../../src/domain/repair";
import {
  analyzeJsonRepair,
  classifyRepairEligibility,
} from "../../src/engine/repair/analyzeJson";
import {
  createDocument,
  createRandom,
  joinTokens,
  type JsonToken,
  pick,
  type Random,
  readMeaning,
} from "../fixtures/randomJson";

const CASES = 20_000;

const candidatesOf = (analysis: RepairAnalysisResult): readonly RepairCandidate[] => {
  if (analysis.kind === "manual") return [];
  return analysis.kind === "ambiguous" ? analysis.choices : [analysis.candidate];
};

describe("the reader that compares two documents", () => {
  it("agrees with JSON.parse about what is JSON", () => {
    const random = createRandom(1);
    for (let count = 0; count < 5_000; count += 1) {
      const text = joinTokens(createDocument(random));
      const cut = random(text.length + 1);
      for (const input of [text, text.slice(0, cut) + text.slice(cut + 1)]) {
        let isJson = true;
        try {
          JSON.parse(input);
        } catch {
          isJson = false;
        }
        expect([input, readMeaning(input) !== null]).toEqual([input, isJson]);
      }
    }
  });

  it.each([
    ['{"a":1,"a":2}', '{"a":2}'],
    ['{"a":1,"b":2}', '{"b":2,"a":1}'],
    ["[1.0]", "[1]"],
    ["[12345678901234567890]", "[12345678901234567891]"],
  ])("sees that %s is not %s", (first, second) => {
    expect(readMeaning(first)).not.toBe(readMeaning(second));
  });

  it("sees no difference in spaces and escapes", () => {
    expect(readMeaning('[ "\\u0061" ]')).toBe(readMeaning('["a"]'));
  });
});

/** Changes some tokens, and tells how many. */
type Mistake = (tokens: JsonToken[], random: Random) => number;

const isSome = (random: Random): boolean => random(3) === 0;

/** Changes one in three of the tokens that qualify. */
const inSome =
  (
    change: (
      token: JsonToken,
      next: JsonToken,
      tokens: readonly JsonToken[],
      index: number,
    ) => boolean,
  ): Mistake =>
  (tokens, random) =>
    tokens.filter((token, index) => {
      const next = tokens[index + 1];
      return next !== undefined && isSome(random) && change(token, next, tokens, index);
    }).length;

const decode = (token: JsonToken): string => JSON.parse(token.written) as string;
const isText = ({ role }: JsonToken): boolean => role === "text" || role === "name";
const isStillJson = (token: JsonToken): boolean =>
  /^"(?:[^"]|\\")*"$/su.test(token.written);

const inOtherQuotes = (open: string, close: string): Mistake =>
  inSome((token) => {
    if (!isText(token) || !isStillJson(token)) return false;
    const inside = token.written.slice(1, -1);
    // Only a quote of the same kind has to be hidden, and only `\'` is a rule.
    if (open !== "'" && inside.includes("'")) return false;
    token.written = open + inside.replaceAll('\\"', '"').replaceAll("'", "\\'") + close;
    return true;
  });

/** Every one of these can be undone in one way only, also several together. */
const SAFE_MISTAKES = {
  "extra comma": inSome((token, next, tokens) => {
    if (token.role !== "comma" || token.written !== ",") return false;
    if (tokens[token.parent]?.written !== "{" || next.role !== "name") return false;
    token.written = ",,";
    return true;
  }),
  "trailing comma": inSome((token, next) => {
    // A comma where the closer is missing looks like a file that was cut.
    if (next.role !== "close" || !/^[\]}]/u.test(next.written)) return false;
    if (token.role === "open" || token.written === "") return false;
    next.space = `,${next.space}`;
    return true;
  }),
  "wrong colon": inSome((token) => {
    if (token.role !== "colon") return false;
    token.written = token.parent % 2 === 0 ? "=" : "=>";
    return true;
  }),
  "single quotes": inOtherQuotes("'", "'"),
  "curly quotes": inOtherQuotes("\u201c", "\u201d"),
  backticks: inOtherQuotes("`", "`"),
  "raw tab": inSome((token) => {
    if (!token.written.includes("\\t")) return false;
    token.written = token.written.replace("\\t", "\t");
    return true;
  }),
  "bare name": inSome((token) => {
    if (token.role !== "name" || !isStillJson(token)) return false;
    const name = decode(token);
    if (!/^[A-Za-z_$][\w$-]*$/u.test(name) || name === "null") return false;
    token.written = name;
    return true;
  }),
  "other number": inSome((token) => {
    if (token.role !== "number") return false;
    const short = token.written.replace(/^(-?)0\./u, "$1.");
    if (short === token.written && token.written.startsWith("-")) return false;
    token.written = short === token.written ? `+${short}` : short;
    return true;
  }),
  "non-breaking space": inSome((token, next) => {
    if (token.role !== "colon") return false;
    next.space = `\u00a0${next.space}`;
    return true;
  }),
  "around the document": (tokens, random) => {
    const [first] = tokens;
    const last = tokens.at(-1);
    if (first === undefined || last === undefined) return 0;
    const kind = random(3);
    if (kind === 0) first.space = `\ufeff${first.space}`;
    if (kind === 1) last.written += ";";
    if (kind === 2) {
      first.space = "```json\n";
      last.written += "\n```";
    }
    return 1;
  },
} satisfies Readonly<Record<string, Mistake>>;

const LIKELY_MISTAKES = {
  "Python word": inSome((token) => {
    if (token.role !== "word") return false;
    token.written =
      token.written === "null"
        ? "None"
        : token.written.charAt(0).toUpperCase() + token.written.slice(1);
    return true;
  }),
  comment: inSome((token, next) => {
    const isLine = token.parent % 2 === 0;
    next.space = isLine ? ` // it's "one", [2\n` : `/* {"a": 1}, */`;
    return true;
  }),
  "line break in a text": inSome((token) => {
    // Only between straight quotes, and after another mistake they may be others.
    if (token.role !== "text" || !/^["'].*\\n/su.test(token.written)) return false;
    token.written = token.written.replace("\\n", "\n");
    return true;
  }),
} satisfies Readonly<Record<string, Mistake>>;

/**
 * Whether its end is clear without the quote. Not beside a text with `//`, which may
 * as well be a comment then, or beside an empty text, whose quotes may be of others.
 */
const isPlainWords = (token: JsonToken, tokens: readonly JsonToken[]): boolean =>
  /^"[\w -]+"$/u.test(token.written) &&
  !tokens.some(({ written }) => written === '""' || written.includes("//"));

const removeQuote = (token: JsonToken): void => {
  token.written = token.written.slice(0, -1);
};

/** At most one of these: two of them could be undone in more than one way. */
const STRUCTURE_MISTAKES = {
  none: () => 0,
  "missing comma": inSome((token, next) => {
    if (token.role !== "comma") return false;
    token.written = "";
    next.space = ` ${next.space}`;
    return true;
  }),
  "missing colon": inSome((token, next) => {
    if (token.role !== "colon") return false;
    token.written = "";
    next.space = ` ${next.space}`;
    return true;
  }),
  /** In all of one container, because a list with both kinds is manual. */
  "semicolon as comma": (tokens, random) => {
    const { parent } = pick(random, tokens);
    const commas = tokens.filter(
      (token) => token.role === "comma" && token.parent === parent,
    );
    for (const comma of commas) comma.written = ";";
    return commas.length;
  },
  /** Only of a kind that the document holds once: another place would do as well. */
  "missing closer": (tokens, random) => {
    const closer = pick(random, tokens);
    const index = tokens.indexOf(closer);
    const isOnlyOne =
      closer.role === "close" &&
      tokens.filter(({ written }) => written === closer.written).length === 1;
    // In front of the closer of an outer container, or at the end.
    const isAtEnd = (tokens[index + 1]?.role ?? "close") === "close";
    if (!isOnlyOne || !isAtEnd || tokens[index - 1]?.role === "open") return 0;
    closer.written = "";
    return 1;
  },
} satisfies Readonly<Record<string, Mistake>>;

const LIKELY_STRUCTURE_MISTAKES = {
  "missing name quote": inSome((token, _colon, tokens, index) => {
    const value = tokens[index + 2];
    if (token.role !== "name" || !isPlainWords(token, tokens) || value === undefined)
      return false;
    if (value.role !== "text" || !isStillJson(value)) return false;
    value.space = "";
    removeQuote(token);
    return true;
  }),
  "missing line quote": inSome((token, next, tokens, index) => {
    const behind = next.role === "comma" ? tokens[index + 2] : next;
    if (token.role !== "text" || !isPlainWords(token, tokens) || behind === undefined)
      return false;
    behind.space = "\n";
    removeQuote(token);
    return true;
  }),
  "several documents": (tokens, random) => {
    const others = createDocument(random);
    const offset = tokens.length;
    const [first] = others;
    if (first === undefined) return 0;
    first.space = "\n";
    for (const token of others) {
      const parent = token.parent < 0 ? -1 : token.parent + offset;
      tokens.push({ ...token, parent });
    }
    return 1;
  },
  "missing outer braces": (tokens) => {
    const [first] = tokens;
    const last = tokens.at(-1);
    if (first?.written !== "{" || last === undefined) return 0;
    const names = tokens
      .filter(({ parent, role }) => parent === 0 && role === "name")
      .map(decode);
    if (new Set(names).size < names.length) return 0;
    first.written = "";
    last.written = "";
    return 1;
  },
} satisfies Readonly<Record<string, Mistake>>;

/** What PRD 8.5 does not allow beside a mistake in the structure. */
const NEVER_TOGETHER: Readonly<Record<string, readonly string[]>> = {
  "missing comma": [
    "bare name",
    "line break in a text",
    "other number",
    "non-breaking space",
  ],
  "missing colon": ["bare name", "line break in a text", "non-breaking space"],
  "missing closer": ["comment", "around the document"],
  "semicolon as comma": ["bare name", "trailing comma"],
  "missing name quote": [
    "backticks",
    "comment",
    "curly quotes",
    "single quotes",
    "wrong colon",
  ],
  "missing line quote": ["comment", "extra comma"],
  "several documents": ["comment"],
  "missing outer braces": ["bare name", "comment", "wrong colon"],
};

/**
 * Whether this closer stands behind a text that has the same one at its end, also with
 * others of its kind between. Once it is lost, it may be the one in the text (PRD 8.3).
 */
const isAlsoInText = (tokens: readonly JsonToken[], index: number): boolean => {
  const closer = tokens[index]?.written ?? "";
  let at = index - 1;
  while (tokens[at]?.written === closer) at -= 1;
  const before = tokens[at];
  return before?.role === "text" && decode(before).trimEnd().endsWith(closer);
};

interface BrokenCase {
  readonly input: string;
  /** Its missing closer may stand in a text, so no repair may be offered. */
  readonly isInText: boolean;
  readonly isLikely: boolean;
  readonly meaning: string | null;
  readonly mistakes: readonly string[];
}

const createBrokenCase = (random: Random): BrokenCase => {
  const tokens = createDocument(random);
  const count = tokens.length;
  let meaning = readMeaning(joinTokens(tokens));
  const closersInText = tokens.filter(
    ({ role }, index) => role === "close" && isAlsoInText(tokens, index),
  );
  const mistakes: string[] = [];
  const make = (all: Readonly<Record<string, Mistake>>, names: readonly string[]) => {
    const name = pick(random, names);
    if (mistakes.includes(name)) return false;
    const isMade = (all[name]?.(tokens, random) ?? 0) > 0;
    if (isMade) mistakes.push(name);
    return isMade;
  };

  const structures = { ...STRUCTURE_MISTAKES, ...LIKELY_STRUCTURE_MISTAKES };
  make(structures, Object.keys(structures));
  const [structure] = mistakes;
  const isInText = closersInText.some(({ written }) => written === "");
  if (structure === "several documents") {
    const second = readMeaning(joinTokens(tokens.slice(count)));
    meaning = `[ ${String(meaning)} , ${String(second)} ]`;
  }
  const allowed = (names: readonly string[]): readonly string[] =>
    names.filter((name) => !NEVER_TOGETHER[structure ?? ""]?.includes(name));
  for (let left = random(4); left > 0; left -= 1) {
    make(SAFE_MISTAKES, allowed(Object.keys(SAFE_MISTAKES)));
  }
  let isLikely = structure !== undefined && structure in LIKELY_STRUCTURE_MISTAKES;
  for (let left = random(3); left > 0; left -= 1) {
    isLikely = make(LIKELY_MISTAKES, allowed(Object.keys(LIKELY_MISTAKES))) || isLikely;
  }
  return { input: joinTokens(tokens), isInText, isLikely, meaning, mistakes };
};

/** The spaces at the end of a line are not part of its text (PRD 8.5). */
const trimTexts = (meaning: string | null): string =>
  (meaning ?? "").replace(/ +"(?= |$)/gu, '"');

describe("mistakes that can be undone in one way", () => {
  it(`gives back the document in ${String(CASES)} cases`, () => {
    const random = createRandom(20_261_228);
    const seen = new Map<string, number>();
    const wrong: unknown[] = [];
    const likelyButOther: string[] = [];
    let inText = 0;

    for (let count = 0; count < CASES; ) {
      const { input, isInText, isLikely, meaning, mistakes } = createBrokenCase(random);
      if (mistakes.length === 0) continue;
      count += 1;
      for (const name of mistakes) seen.set(name, (seen.get(name) ?? 0) + 1);

      const analysis = analyzeJsonRepair(input);
      const repaired =
        analysis.kind === "safe" || analysis.kind === "likely"
          ? readMeaning(analysis.candidate.repairedText)
          : null;
      if (isInText && analysis.kind === "manual") {
        inText += 1;
        continue;
      }
      const isExpectedKind =
        !isInText && analysis.kind === (isLikely ? "likely" : "safe");
      if (isExpectedKind && repaired === meaning) continue;
      // The only likely result that differs: reviewed by hand, and named in the PRD.
      if (
        isExpectedKind &&
        mistakes[0] === "missing line quote" &&
        trimTexts(repaired) === trimTexts(meaning)
      ) {
        likelyButOther.push(input);
        continue;
      }
      wrong.push({ input, kind: analysis.kind, meaning, mistakes, repaired });
    }

    console.log(
      `${String(likelyButOther.length)} likely results without the spaces at the end of a line. For example:`,
      likelyButOther.sort((a, b) => a.length - b.length).slice(0, 3),
    );
    console.log(
      `${String(inText)} for manual editing, because the closer may be in a text.`,
    );
    expect(wrong).toEqual([]);
    expect(inText).toBeGreaterThan(20);
    // Every mistake was made often enough to mean something.
    const all = { ...STRUCTURE_MISTAKES, ...LIKELY_STRUCTURE_MISTAKES };
    const names = Object.keys({ ...all, ...SAFE_MISTAKES, ...LIKELY_MISTAKES });
    for (const name of names.filter((one) => one !== "none")) {
      expect([name, (seen.get(name) ?? 0) >= 100]).toEqual([name, true]);
    }
  }, 120_000);
});

/** What one change of a kind may take away and write. Joined changes follow in order. */
const ALLOWED_EDITS: Readonly<
  Record<SyntaxEditKind, readonly (readonly [removed: string, written: string])[]>
> = {
  "byte-order-mark": [["\\ufeff", ""]],
  "code-fence": [["[ \\t]*```(?:json)?[ \\t]*\\r?\\n?|\\r?\\n?```\\s*", ""]],
  comment: [["\\/\\/[^\\r\\n]*|#[^\\r\\n]*|\\/\\*(?:(?!\\*\\/).)*\\*\\/", " "]],
  "control-character": [["[\\0-\\x1f]", "\\\\(?:[bfnrt]|u00[01][\\da-f])"]],
  "documents-to-array": [["", "[[\\],]"]],
  "escaped-single-quote": [["\\\\'", "'"]],
  "extra-comma": [[",", ""]],
  "final-semicolon": [[";", ""]],
  "last-values-to-array": [["", "[[\\],]"]],
  "line-break-in-text": [["\\r\\n|\\r|\\n", "(?:\\\\r)?\\\\n|\\\\r"]],
  "missing-closing-delimiter": [["", "[\\]}]+"]],
  "missing-colon": [["", ":"]],
  "missing-comma": [["", ","]],
  "missing-inner-delimiter": [["", "[\\]}]+"]],
  "missing-line-quote": [["", '"']],
  "missing-name-quote": [["", '"']],
  "missing-outer-braces": [["", "[{}]"]],
  "non-breaking-space": [["\\u00a0", " "]],
  "number-form": [
    ["\\+(?<digits>\\d.*)", "\\k<digits>"],
    ["(?<sign>-?)(?<rest>\\..*)", "\\k<sign>0\\k<rest>"],
  ],
  "object-and-value-to-array": [
    ["", "\\["],
    ["", "\\},"],
    ["\\}", "\\]"],
  ],
  "other-quote-delimiters": [["[\\u2018-\\u201f`]", '"']],
  "pair-to-array": [["", "[[\\],]"]],
  "pair-to-object": [["", "[{:}]"]],
  "plain-property-word": [["(?<word>[A-Za-z]+)", '"\\k<word>"']],
  "python-word": [
    ["True", "true"],
    ["False", "false"],
    ["None", "null"],
  ],
  "single-quote-delimiters": [["'", '"']],
  "trailing-comma": [[",", ""]],
  "unescaped-double-quote": [['"', '\\\\"']],
  "unquoted-name": [["(?<name>[\\p{L}\\p{M}\\p{N}_$-]+)", '"\\k<name>"']],
  "wrong-colon": [["=>?", ":"]],
  "wrong-comma": [[";", ","]],
};

const isAllowed = (removed: string, { kinds, replacement }: SyntaxEdit): boolean => {
  // Each kind takes its part of both texts. The parts stand in the order of the kinds.
  const matches = (from: number, inRemoved: number, inWritten: number): boolean => {
    const kind = kinds[from];
    if (kind === undefined) {
      return inRemoved === removed.length && inWritten === replacement.length;
    }
    for (const [takes, writes] of ALLOWED_EDITS[kind]) {
      const pair = new RegExp(`^(?:${takes})\0(?:${writes})$`, "su");
      for (let a = inRemoved; a <= removed.length; a += 1) {
        for (let b = inWritten; b <= replacement.length; b += 1) {
          const part = `${removed.slice(inRemoved, a)}\0${replacement.slice(inWritten, b)}`;
          if (pair.test(part) && matches(from + 1, a, b)) return true;
        }
      }
    }
    return false;
  };
  return matches(0, 0, 0);
};

const BROKEN_PIECES = [
  ...Array.from("{}[]:,;=\"'`#0a.+- \n\t\u201c\u201d\u00a0\ufeff"),
  ",,",
  "=>",
  "\\'",
  "//",
  "/* , */",
  "True",
  "None",
  "'b'",
  '"c": ',
  "\n{}",
];

/** Moves, removes, adds or replaces a few characters anywhere, also inside of texts. */
const damage = (text: string, random: Random): string => {
  const chars = Array.from(text);
  for (let left = 1 + random(3); left > 0; left -= 1) {
    const index = random(chars.length + 1);
    const kind = random(4);
    if (kind === 0) chars.splice(index, 1);
    else if (kind === 1) chars.splice(index, 0, pick(random, BROKEN_PIECES));
    else if (kind === 2) chars.splice(index, 1, pick(random, BROKEN_PIECES));
    // `[1,2]` to `[12,]`.
    else chars.splice(random(chars.length + 1), 0, ...chars.splice(index, 1));
  }
  return chars.join("");
};

/**
 * One slip of the finger: a character of structure or a quote is lost, doubled, or one
 * place off. Null for a slip that leaves no trace of the original. A second opener looks
 * like a lost closer, also one that slipped out of a text such as `"[1] a"`. A comma one
 * digit off gives two other numbers, and with an opener a value changes its container.
 */
const slip = (text: string, random: Random): string | null => {
  const places = Array.from(text.matchAll(/[{}[\]:,"]/gu), ({ index }) => index);
  const at = pick(random, places);
  const char = text.charAt(at);
  const kind = random(3);
  if (kind === 0) return text.slice(0, at) + text.slice(at + 1);
  if (kind === 1) {
    return "{[".includes(char) ? null : text.slice(0, at) + char + text.slice(at);
  }
  const pair = text.slice(at, at + 2);
  if (/^"[{[]/u.test(pair)) return null;
  if (!pair.includes('"') && !/^[}\]:,\s]{2}$/u.test(pair)) return null;
  return text.slice(0, at) + pair.charAt(1) + char + text.slice(at + 2);
};

describe("mistakes that can collide", () => {
  it.each([
    [",", "missing-comma", "", false],
    ["", "missing-comma", ",", true],
    ["", "missing-comma", ",1", false],
    ["+1", "number-form", "1", true],
    ["+1", "number-form", "2", false],
    ["-.5", "number-form", "-0.5", true],
    ["-.5", "number-form", "0.5", false],
    ["a", "unquoted-name", '"a"', true],
    ["a", "unquoted-name", '"b"', false],
    ["/* a */1", "comment", " ", false],
  ] as const)(
    "knows if %j may change with %s to %j",
    (removed, kind, replacement, is) => {
      const edit = {
        endOffset: 0,
        kinds: [kind],
        replacement,
        startOffset: 0,
      } as const;
      expect(isAllowed(removed, { ...edit, type: "replace" })).toBe(is);
    },
  );

  it(`changes only what a rule allows in ${String(CASES)} cases`, () => {
    const random = createRandom(12);
    const offered = { ambiguous: 0, likely: 0, manual: 0, safe: 0 };
    const wrong: unknown[] = [];

    for (let count = 0; count < CASES; ) {
      const input = damage(joinTokens(createDocument(random)), random);
      if (readMeaning(input) !== null) continue;
      count += 1;
      const analysis = analyzeJsonRepair(input);
      offered[analysis.kind] += 1;

      for (const candidate of candidatesOf(analysis)) {
        let text = "";
        let at = 0;
        let isGood = true;
        for (const edit of candidate.edits) {
          // In order, and no character twice.
          isGood &&= edit.startOffset >= at && edit.endOffset >= edit.startOffset;
          const removed = input.slice(edit.startOffset, edit.endOffset);
          isGood &&= isAllowed(removed, edit);
          text += input.slice(at, edit.startOffset) + edit.replacement;
          at = edit.endOffset;
        }
        text += input.slice(at);
        isGood &&= text === candidate.repairedText && readMeaning(text) !== null;
        isGood &&=
          candidate.assumptions.length > 0 === (analysis.kind === "likely") ||
          analysis.kind === "ambiguous";
        if (!isGood) wrong.push({ edits: candidate.edits, input, text });
      }
    }

    console.log(`${String(CASES)} collisions:`, offered);
    expect(wrong).toEqual([]);
    for (const kind of ["safe", "likely", "ambiguous"] as const) {
      expect([kind, offered[kind] >= 20]).toEqual([kind, true]);
    }
  }, 120_000);

  it(`keeps the original in every safe repair of one slip, in ${String(CASES)} cases`, () => {
    const random = createRandom(20_261_229);
    const offered = { ambiguous: 0, likely: 0, manual: 0, safe: 0 };
    const wrong: unknown[] = [];

    for (let count = 0; count < CASES; ) {
      const original = joinTokens(createDocument(random));
      const input = slip(original, random);
      if (input === null || readMeaning(input) !== null) continue;
      count += 1;
      const analysis = analyzeJsonRepair(input);
      offered[analysis.kind] += 1;
      if (analysis.kind !== "safe") continue;
      const { repairedText } = analysis.candidate;
      if (readMeaning(repairedText) !== readMeaning(original)) {
        wrong.push({ input, original, repairedText });
      }
    }

    console.log(`${String(CASES)} slips:`, offered);
    expect(wrong).toEqual([]);
    expect(offered.safe).toBeGreaterThan(1_000);
  }, 120_000);
});

const PLAIN_LITERALS = ["true", "false", "null"];
const NO_VALUE_WORDS = [
  ...PLAIN_LITERALS,
  "none",
  "nil",
  "undefined",
  "nan",
  "inf",
  "infinity",
];

/** Lost, doubled, wrong or swapped letters: at most one of them between two words. */
const isOneSlipAway = (word: string, literal: string): boolean => {
  if (Math.abs(word.length - literal.length) > 1) return false;
  let start = 0;
  while (start < word.length && word[start] === literal[start]) start += 1;
  const left = word.slice(start);
  const right = literal.slice(start);
  return (
    left.slice(1) === right.slice(1) ||
    left.slice(1) === right ||
    left === right.slice(1) ||
    left === right.charAt(1) + right.charAt(0) + right.slice(2)
  );
};

/** The words that section B of the plan refuses, written down a second time. */
const isRefusedWord = (word: string): boolean => {
  const small = word.toLowerCase();
  return (
    NO_VALUE_WORDS.includes(small) ||
    NO_VALUE_WORDS.some(
      (first) =>
        small.startsWith(first) && NO_VALUE_WORDS.includes(small.slice(first.length)),
    ) ||
    PLAIN_LITERALS.some((literal) => isOneSlipAway(small, literal))
  );
};

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

const inAnyCapitals = (word: string, random: Random): string =>
  Array.from(word, (char) => (random(3) === 0 ? char.toUpperCase() : char)).join("");

/** One letter of the word lost, added, replaced or swapped with its neighbour. */
const slipInWord = (word: string, random: Random): string => {
  const at = random(word.length);
  const letter = pick(random, Array.from(LETTERS));
  const before = word.slice(0, at);
  const after = word.slice(at);
  return pick(random, [
    before + after.slice(1),
    before + letter + after,
    word + letter,
    before + letter + after.slice(1),
    before + after.charAt(1) + after.charAt(0) + after.slice(2),
  ]);
};

/** Names, words close to a literal, and letters in any order. */
const createPlainWord = (random: Random): string => {
  for (;;) {
    const kind = random(3);
    let word = pick(random, [
      "John",
      "active",
      "yes",
      "USD",
      "x",
      "trueish",
      "falsely",
    ]);
    if (kind === 1) {
      word = pick(random, NO_VALUE_WORDS);
      for (let left = 2 + random(2); left > 0; left -= 1)
        word = slipInWord(word, random);
    }
    if (kind === 2) {
      word = Array.from({ length: 1 + random(12) }, () =>
        pick(random, Array.from(LETTERS)),
      ).join("");
    }
    word = inAnyCapitals(word, random);
    if (word !== "" && !isRefusedWord(word)) return word;
  }
};

const createRefusedWord = (random: Random): string => {
  for (;;) {
    const kind = random(3);
    let word = pick(random, NO_VALUE_WORDS);
    if (kind === 1) word += pick(random, NO_VALUE_WORDS);
    if (kind === 2) word = slipInWord(pick(random, PLAIN_LITERALS), random);
    word = inAnyCapitals(word, random);
    // These six have a meaning of their own.
    if (!["true", "false", "null", "True", "False", "None"].includes(word)) return word;
  }
};

const isRepairOffered = (input: string): boolean =>
  classifyRepairEligibility({ diagnosticCode: "json.missing-comma", input }).isEligible;

const isScalar = ({ role }: JsonToken): boolean =>
  role === "number" || role === "text" || role === "word";

const hasNameTwice = (tokens: readonly JsonToken[]): boolean => {
  const names = tokens
    .filter(({ role }) => role === "name")
    .map((token) => `${String(token.parent)} ${decode(token)}`);
  return new Set(names).size < names.length;
};

/** A document in which one or more property values have lost both quotes. */
const createPlainWordCase = (
  random: Random,
): { readonly tokens: JsonToken[]; readonly words: readonly JsonToken[] } => {
  for (;;) {
    const tokens = createDocument(random);
    if (hasNameTwice(tokens)) continue;
    const values = Array.from(tokens.keys()).filter((index) => {
      const token = tokens[index];
      return (
        token !== undefined && isScalar(token) && tokens[index - 1]?.role === "colon"
      );
    });
    if (values.length === 0) continue;
    const always = pick(random, values);
    const words: JsonToken[] = [];
    for (const index of values) {
      const value = tokens[index];
      if (value === undefined || (index !== always && !isSome(random))) continue;
      // Not a "word", which the mistakes take for a literal.
      const word: JsonToken = {
        ...value,
        role: "text",
        written: createPlainWord(random),
      };
      tokens[index] = word;
      words.push(word);
      const next = tokens[index + 1];
      if (next !== undefined && isSome(random)) {
        next.space = pick(random, [" ", "\t", "\n", " \r\n  "]);
      }
    }
    return { tokens, words };
  }
};

describe("plain words as property values", () => {
  it.each([
    ["John", false],
    ["fal", false],
    ["trueish", false],
    ["flase", true],
    ["NUL", true],
    ["ttrue", true],
    ["nulll", true],
    ["tree", true],
    ["noneNaN", true],
  ])("knows if %s is refused", (word, is) => {
    expect(isRefusedWord(word)).toBe(is);
  });

  it(`quotes the words and nothing else in ${String(CASES)} cases`, () => {
    const random = createRandom(20_261_230);
    const wrong: unknown[] = [];
    let several = 0;

    for (let count = 0; count < CASES; count += 1) {
      const { tokens, words } = createPlainWordCase(random);
      if (words.length > 1) several += 1;
      const input = joinTokens(tokens);
      const assumptions: RepairAssumption[] = [];
      let at = 0;
      for (const token of tokens) {
        const startOffset = at + token.space.length;
        at = startOffset + token.written.length;
        if (words.includes(token)) {
          assumptions.push({ endOffset: at, kind: "plain-property-word", startOffset });
        }
      }
      for (const word of words) word.written = `"${word.written}"`;
      const expected = joinTokens(tokens);

      const analysis = analyzeJsonRepair(input);
      const isGood =
        isRepairOffered(input) &&
        analysis.kind === "likely" &&
        analysis.candidate.repairedText === expected &&
        isDeepStrictEqual(analysis.candidate.assumptions, assumptions);
      if (!isGood) wrong.push({ analysis, expected, input });
    }

    expect(wrong).toEqual([]);
    expect(several).toBeGreaterThan(1_000);
  }, 120_000);

  it(`leaves a refused word to the user in ${String(CASES)} cases`, () => {
    const random = createRandom(20_261_231);
    const wrong: unknown[] = [];

    for (let count = 0; count < CASES; count += 1) {
      const { tokens, words } = createPlainWordCase(random);
      pick(random, words).written = createRefusedWord(random);
      const input = joinTokens(tokens);
      const { kind } = analyzeJsonRepair(input);
      if (kind !== "manual" || isRepairOffered(input)) {
        wrong.push({ input, kind });
      }
    }

    expect(wrong).toEqual([]);
  }, 120_000);

  it(`stays manual beside any other mistake in ${String(CASES)} cases`, () => {
    const random = createRandom(20_270_101);
    const others: Readonly<Record<string, Mistake>> = {
      ...SAFE_MISTAKES,
      ...LIKELY_MISTAKES,
      ...STRUCTURE_MISTAKES,
      ...LIKELY_STRUCTURE_MISTAKES,
      "word in a list": inSome((token, _next, tokens) => {
        if (!isScalar(token) || tokens[token.parent]?.written !== "[") return false;
        token.written = createPlainWord(random);
        return true;
      }),
      "name that comes back": (tokens) => {
        const names = tokens.filter(({ role }) => role === "name");
        const name = pick(random, names);
        const other = names.find((one) => one !== name && one.parent === name.parent);
        if (other === undefined) return 0;
        other.written = name.written;
        return 1;
      },
    };
    const names = Object.keys(others).filter((name) => name !== "none");
    const seen = new Map<string, number>();
    const wrong: unknown[] = [];

    for (let count = 0; count < CASES; count += 1) {
      const name = pick(random, names);
      let { tokens } = createPlainWordCase(random);
      while ((others[name]?.(tokens, random) ?? 0) === 0) {
        ({ tokens } = createPlainWordCase(random));
      }
      seen.set(name, (seen.get(name) ?? 0) + 1);
      const input = joinTokens(tokens);
      const { kind } = analyzeJsonRepair(input);
      if (kind !== "manual" || isRepairOffered(input)) {
        wrong.push({ input, kind, name });
      }
    }

    expect(wrong).toEqual([]);
    for (const name of names) {
      expect([name, (seen.get(name) ?? 0) >= 100]).toEqual([name, true]);
    }
  }, 120_000);
});
