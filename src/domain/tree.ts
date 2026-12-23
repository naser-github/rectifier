/** One row of the Tree and Object views, in document order. */
export interface TreeRow {
  readonly depth: number;
  /** Member name as written without quotes, array index, or "" for the root. */
  readonly key: string;
  /** Source text of a scalar; "" for an object or array. */
  readonly value: string;
  readonly kind: "object" | "array" | "value";
  readonly childCount: number;
  /** Index of the first row after this row and everything inside it. */
  readonly end: number;
}
