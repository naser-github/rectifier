/**
 * Broken inputs of a given size for the speed tests: one for each repair rule, with
 * the mistake in every item where that is possible, and the inputs that were over the
 * time limits before.
 */
type CreateInput = (size: number) => string;

/** The size of a file, where a curly quote has three bytes. */
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

interface RuleInput {
  readonly create: CreateInput;
  readonly outcome: "ambiguous" | "likely" | "manual" | "safe" | "valid";
}

const list =
  (item: string): CreateInput =>
  (size) =>
    `[${item.repeat(Math.floor((size - 3) / bytesOf(item)))}1]`;

/** The text around and between zeros, which are the most values that fit. */
const zeros =
  (start: string, end = "0]"): CreateInput =>
  (size) =>
    start + "0,".repeat(Math.floor((size - bytesOf(start + end)) / 2)) + end;

const lines =
  (line: string): CreateInput =>
  (size) =>
    line.repeat(Math.floor(size / line.length));

/** Properties with a name each, because a name that comes back is no safe reading. */
const properties: CreateInput = (size) =>
  Array.from(
    { length: Math.floor(size / 16) },
    (_, index) => `"${String(1_000_000 + index)}": 123`,
  ).join(",\n");

/** At most a million changes in 10 MB: that is the limit of a repair. */
const RULE_INPUTS = {
  "missing commas": { create: list('{"id":1 "ok":2},'), outcome: "safe" },
  "missing colons": { create: list('{"id" 1,"ok":2},'), outcome: "safe" },
  "extra commas": { create: list('{"id":1,,"ok":2},'), outcome: "safe" },
  "trailing commas": { create: list('{"id":1,"n":2,},'), outcome: "safe" },
  "equals signs": { create: list('{"id"=1,"name"=>12345},'), outcome: "safe" },
  "semicolons as commas": { create: list('{"id":1;"ok":2},'), outcome: "safe" },
  "a final semicolon": { create: zeros("[", "0];"), outcome: "safe" },
  "inner closers": { create: list('{"id":[1,2},"abcd",'), outcome: "safe" },
  "names without quotes": { create: list("{id:123,name:123456789},"), outcome: "safe" },
  "other numbers": {
    create: list("+1.23456789,.123456789,-.123456789,"),
    outcome: "safe",
  },
  "a byte order mark": { create: zeros("\ufeff["), outcome: "safe" },
  "a code fence": { create: zeros("```json\n[", "0]\n```"), outcome: "safe" },
  "non-breaking spaces": { create: list('{"id":\u00a01,"ok":2},'), outcome: "safe" },
  "raw tabs": { create: list('"one\ttwo three four",'), outcome: "safe" },
  "escaped single quotes": {
    create: list("'it\\'s all good, all of it, yes',"),
    outcome: "safe",
  },
  "single quotes": {
    create: list("{'id':'one two three four five six'},"),
    outcome: "safe",
  },
  "curly quotes": {
    create: list("{\u201cid\u201d:\u201cone two three four five six\u201d},"),
    outcome: "safe",
  },
  "quotes inside texts": {
    create: list("'one \"two\" three four five six seven eight',"),
    outcome: "safe",
  },
  "Python words": { create: list('{"id":None,"b":1},'), outcome: "likely" },
  comments: { create: list('{"id":1/* a */},'), outcome: "likely" },
  "texts without an end": { create: list('"one two three,\n'), outcome: "likely" },
  "names without an end": {
    create: (size) => `{${'"ab: "cdefgh",'.repeat(Math.floor((size - 9) / 14))}"a":1}`,
    outcome: "likely",
  },
  "line breaks in texts": { create: list('"one two\nthree",'), outcome: "likely" },
  "several documents": { create: lines('{"id":1,"b":2}\n'), outcome: "likely" },
  "missing outer braces": { create: properties, outcome: "likely" },
} satisfies Readonly<Record<string, RuleInput>>;

/** A validation of 10 MB of these took more than 5 s before step 12. */
const SLOW_INPUTS = {
  "valid zeros": { create: zeros("["), outcome: "valid" },
  "zeros and one comment": { create: zeros("[/* x */"), outcome: "likely" },
  "a choice and zeros": { create: zeros('["a\n" 2,\n'), outcome: "ambiguous" },
  "a choice, a colon and zeros without an end": {
    create: zeros('["a: b\n" 2,\n', "0"),
    outcome: "manual",
  },
  "a choice and zeros without braces": {
    create: zeros('"x":0,\n"a\n" 1,\n"b":['),
    outcome: "ambiguous",
  },
} satisfies Readonly<Record<string, RuleInput>>;

export const PLAIN_WORD_SPEED_INPUTS = {
  "one plain property word near the end": {
    create: (size: number) => {
      const entry = '{"id":1,"ready":true},\n';
      const end = '{"name":John}]';
      return (
        "[" + entry.repeat(Math.floor((size - end.length - 1) / entry.length)) + end
      );
    },
    outcome: "likely",
  },
  "many plain property words": {
    create: list('{"name":John},\n'),
    outcome: "likely",
  },
} satisfies Readonly<Record<string, RuleInput>>;

export const SPEED_INPUTS: Readonly<Record<string, RuleInput>> = {
  ...RULE_INPUTS,
  ...SLOW_INPUTS,
  ...PLAIN_WORD_SPEED_INPUTS,
};
