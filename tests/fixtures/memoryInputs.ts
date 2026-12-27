/** Broken inputs of about 10 MB, each heavy on another part of the repair. */
const SIZE = 10 * 1024 * 1024;

/** Ten million lexemes and one error. */
export const manyValues = (): string => `[${"0,".repeat(SIZE / 2 - 1)}]`;

export const MEMORY_INPUTS = {
  /** As many changes as the limit allows. */
  "many changes": (): string => `[${"123456789 ".repeat(1_000_000)}1]`,
  /** As many comments as the limit allows. A likely repair names each of them. */
  "many assumptions": (): string => `[${"1234/*x*/,".repeat(1_000_000)}1]`,
  "many values": manyValues,
  /** The missing bracket can stand after each of the four objects. */
  "four choices": (): string => {
    const properties = Array.from(
      { length: 210_000 },
      (_, index) => `"${String(index)}":[0]`,
    );
    const item = `{${properties.join(",")}}`;
    return `[[${[item, item, item, item].join(",")}]`;
  },
  "one long text": (): string => `["${"x".repeat(SIZE - 5)}",]`,
} satisfies Readonly<Record<string, () => string>>;

export type MemoryInputName = keyof typeof MEMORY_INPUTS;
