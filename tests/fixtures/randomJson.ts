/**
 * Random JSON documents as tokens, and a reader of its own to compare two texts. It
 * keeps names that come back, the order and every digit, which `JSON.parse` loses.
 */
export type Random = (below: number) => number;

/** Mulberry32: the same numbers for the same seed. */
export const createRandom = (seed: number): Random => {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
};

export const pick = <Item>(random: Random, items: readonly Item[]): Item => {
  const item = items[random(items.length)];
  if (item === undefined) throw new Error("nothing to pick from");
  return item;
};

export interface JsonToken {
  readonly role:
    | "close"
    | "colon"
    | "comma"
    | "name"
    | "number"
    | "open"
    | "text"
    | "word";
  /** The container of the token, by the index of its opener. -1 for the root value. */
  readonly parent: number;
  /** As it is written. A mistake changes it. */
  written: string;
  /** Spaces and line breaks in front of it. */
  space: string;
}

const NUMBERS = [
  "0",
  "-0",
  "7",
  "-12",
  "0.5",
  "-0.25",
  "3.10",
  "1e5",
  "2.50E+3",
  "0.1e-7",
  "12345678901234567890",
  "0.10000000000000000001",
];
const WORDS = ["true", "false", "null"];
/** Names come back often, and some look like code or like a number. */
const NAMES = [
  "a",
  "b",
  "id",
  "$ref",
  "user-name",
  "a b",
  "",
  "1st",
  "été",
  "null",
  "x_1",
];
/** A quote stands between letters or behind a space: beside structure it is unclear. */
const TEXTS = [
  "",
  "a",
  "one two",
  "it's fine",
  'say "hi" now',
  "tab\there",
  "a\tb",
  "line\nbreak",
  "back\\slash",
  "é ü 漢 😀",
  "half \ud800 pair",
  "x: y, z",
  "[1, 2] {3}",
  "// no comment",
  "True",
  "007",
  " spaces ",
];

/** One of the ways to write a text in JSON. */
const writeText = (random: Random, text: string): string => {
  const written = JSON.stringify(text);
  return random(4) === 0
    ? written.replace(/[a-zé]/u, (char) => {
        const code = char.charCodeAt(0).toString(16).padStart(4, "0");
        return `\\u${code}`;
      })
    : written;
};

export const createDocument = (random: Random): JsonToken[] => {
  const tokens: JsonToken[] = [];
  const lineBreak = pick(random, ["", "", "\n", "\r\n"]);
  const add = (role: JsonToken["role"], parent: number, written: string): void => {
    const space =
      role === "comma" || role === "colon" || random(3) > 0
        ? ""
        : pick(random, [" ", "  ", `${lineBreak} `]);
    tokens.push({ parent, role, space, written });
  };
  const addValue = (parent: number, depth: number): void => {
    const kind = random(depth === 0 ? 2 : depth > 3 ? 4 : 7);
    const isObject = depth === 0 ? kind === 0 : kind === 4 || kind === 5;
    if (depth > 0 && kind < 4) {
      if (kind === 0) add("word", parent, pick(random, WORDS));
      else if (kind === 1) add("number", parent, pick(random, NUMBERS));
      else add("text", parent, writeText(random, pick(random, TEXTS)));
      return;
    }
    const opener = tokens.length;
    add("open", parent, isObject ? "{" : "[");
    const count = depth === 0 ? 1 + random(4) : random(4);
    for (let index = 0; index < count; index += 1) {
      if (index > 0) add("comma", opener, ",");
      if (isObject) {
        add("name", opener, writeText(random, pick(random, NAMES)));
        add("colon", opener, ":");
      }
      addValue(opener, depth + 1);
    }
    add("close", opener, isObject ? "}" : "]");
  };
  addValue(-1, 0);
  return tokens;
};

export const joinTokens = (tokens: readonly JsonToken[]): string =>
  tokens.map(({ space, written }) => space + written).join("");

const TOKEN =
  // eslint-disable-next-line no-control-regex -- JSON allows none of them in a text
  /[ \t\r\n]*(?:([{}[\]:,])|("(?:[^"\\\0-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.+-]))/uy;

/**
 * What a text of strict JSON says, with every text decoded and every number as it is
 * written; null when it is no JSON.
 */
export const readMeaning = (text: string): string | null => {
  const tokens: string[] = [];
  let end = text.length;
  while (end > 0 && " \t\r\n".includes(text.charAt(end - 1))) end -= 1;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < end) {
    const found = TOKEN.exec(text);
    if (found === null) return null;
    const [, structure, string, plain] = found;
    tokens.push(
      string === undefined
        ? (structure ?? plain ?? "")
        : // One text only, so nothing that `JSON.parse` could lose.
          JSON.stringify(JSON.parse(string)),
    );
  }

  let at = 0;
  const take = (token: string): boolean => {
    if (tokens[at] !== token) return false;
    at += 1;
    return true;
  };
  const takeItems = (closer: string, takeItem: () => boolean): boolean => {
    if (take(closer)) return true;
    do {
      if (!takeItem()) return false;
    } while (take(","));
    return take(closer);
  };
  const takeValue = (): boolean => {
    if (take("[")) return takeItems("]", takeValue);
    if (take("{")) {
      return takeItems("}", () => {
        if (tokens[at]?.startsWith('"') !== true) return false;
        at += 1;
        return take(":") && takeValue();
      });
    }
    const token = tokens[at];
    if (token === undefined || /^[}\]:,]$/u.test(token)) return false;
    at += 1;
    return true;
  };
  return takeValue() && at === tokens.length ? tokens.join(" ") : null;
};
