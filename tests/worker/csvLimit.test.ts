/** Step 20: CSV output is refused above 50 MB, as XML and Beautify are. */
import Papa from "papaparse";
import { afterEach, describe, expect, it, vi } from "vitest";

import { convertToCsv } from "../../src/worker/converters";

const refusedMessage =
  "Cannot convert to CSV: the output would pass 50 MB, because the input has too many columns or is too large.";

/** Every row adds a column, so the table grows with the square of the rows. */
const sparse = (rows: number): string =>
  `[${Array.from({ length: rows }, (_, index) => `{"c${String(index)}":1}`).join(",")}]`;

describe("CSV output limit", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses a small input whose table would pass 50 MB", () => {
    expect(convertToCsv(sparse(8_000), 1)).toEqual({
      kind: "refused",
      message: refusedMessage,
    });
  }, 60_000);

  it("stops while generating, not after", () => {
    const unparse = vi.spyOn(Papa, "unparse");

    expect(convertToCsv(sparse(100), 1, 1_000)).toMatchObject({ kind: "refused" });
    expect(unparse.mock.calls.length).toBeLessThan(20);
  });

  it("counts UTF-8 bytes and allows output exactly at the limit", () => {
    // "é\néé" is 3 characters of 2 bytes and one line feed.
    expect(convertToCsv('{"é":"éé"}', 1, 7)).toMatchObject({
      kind: "converted",
      document: { text: "é\néé" },
    });
    expect(convertToCsv('{"é":"éé"}', 1, 6)).toMatchObject({ kind: "refused" });
  });
});
