import { describe, expect, it } from "vitest";

import { visibleRowIndices } from "../../../src/components/result/treeRows";
import { readJson } from "../../../src/engine/json/reader";
import { buildTreeRows } from "../../../src/engine/json/rows";

const rowsOf = (json: string) => {
  const read = readJson(json);
  if (!read.ok) throw new Error("invalid fixture");
  return buildTreeRows(read.root);
};

describe("buildTreeRows", () => {
  it("produces one row for a scalar root", () => {
    expect(rowsOf("42")).toEqual([
      { depth: 0, key: "", value: "42", kind: "value", childCount: 0, end: 1 },
    ]);
  });

  it("keeps source tokens, key order and duplicate keys", () => {
    const rows = rowsOf('{"b":1.0,"10":12345678901234567890,"b":"\\u00e9"}');

    expect(rows.slice(1).map((row) => [row.key, row.value])).toEqual([
      ["b", "1.0"],
      ["10", "12345678901234567890"],
      ["b", '"\\u00e9"'],
    ]);
  });

  it("records kind, depth, child count and the end of each subtree", () => {
    const rows = rowsOf('{"a":[1,{}],"b":2}');

    expect(rows.map((row) => [row.kind, row.depth, row.childCount, row.end])).toEqual([
      ["object", 0, 2, 5],
      ["array", 1, 2, 4],
      ["value", 2, 0, 3],
      ["object", 2, 0, 4],
      ["value", 1, 0, 5],
    ]);
  });

  it("handles 8,000 levels", () => {
    const rows = rowsOf("[".repeat(8_000) + "]".repeat(8_000));

    expect(rows).toHaveLength(8_000);
    expect(rows[0]?.end).toBe(8_000);
  });
});

describe("visibleRowIndices", () => {
  const rows = rowsOf('{"a":[1,2],"b":2}');

  it("lists every row when nothing is collapsed", () => {
    expect(visibleRowIndices(rows, new Set())).toEqual([0, 1, 2, 3, 4]);
  });

  it("skips what is inside a collapsed container", () => {
    expect(visibleRowIndices(rows, new Set([1]))).toEqual([0, 1, 4]);
    expect(visibleRowIndices(rows, new Set([0]))).toEqual([0]);
  });
});
