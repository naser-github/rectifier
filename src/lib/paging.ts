/** Only one page is in the document, however long the list is. */
export const PAGE_SIZE = 100;

export interface Page {
  readonly index: number;
  readonly last: number;
  /** The range of the list that the page shows. */
  readonly start: number;
  readonly end: number;
}

/** The wanted page, or the last one when the list is shorter by now. */
export const pageAt = (count: number, wanted: number): Page => {
  const last = Math.max(Math.ceil(count / PAGE_SIZE) - 1, 0);
  const index = Math.min(wanted, last);
  const start = index * PAGE_SIZE;
  return { end: Math.min(start + PAGE_SIZE, count), index, last, start };
};
