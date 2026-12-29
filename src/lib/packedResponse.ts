/**
 * How a repair crosses from the worker to the page. It can hold a million edits,
 * and the page stands still while the browser copies one object for each. Number
 * lists are handed over without a copy, so only making the objects is left.
 */
import type {
  RepairAssumption,
  RepairAssumptionKind,
  RepairCandidate,
  SyntaxEdit,
  SyntaxEditKind,
} from "../domain/repair";
import type { WorkerResponse } from "../domain/workerProtocol";

/** Whole numbers: each item is one row, and the rows follow one another. */
type Rows = Uint32Array<ArrayBuffer>;

/** What the rows point at. All candidates share it. */
interface Tables {
  readonly assumptionKinds: readonly RepairAssumptionKind[];
  readonly editKinds: readonly (readonly SyntaxEditKind[])[];
  readonly replacements: readonly string[];
}

interface PackedCandidate extends Omit<RepairCandidate, "assumptions" | "edits"> {
  /** Start, end, and the place of the kind. */
  readonly assumptionRows: Rows;
  /** Start, end, and the places of the kinds and of the replacement. */
  readonly editRows: Rows;
}

const ASSUMPTION_WIDTH = 3;
const EDIT_WIDTH = 4;

type AnalysisResponse = Extract<WorkerResponse, { kind: "repair-analysis-complete" }>;

interface PackedAnalysis extends Omit<AnalysisResponse, "analysis" | "kind"> {
  readonly analysis:
    | { readonly kind: "likely" | "safe" }
    | { readonly kind: "ambiguous"; readonly manualGuidance: string };
  readonly candidates: readonly PackedCandidate[];
  readonly kind: "packed-analysis";
  readonly tables: Tables;
}

/** What the worker posts. */
export type PackedResponse = PackedAnalysis | WorkerResponse;

/** Gives each different value its place in one list. */
const createTable = <Value>(keyOf: (value: Value) => string) => {
  const values: Value[] = [];
  const places = new Map<string, number>();
  return {
    placeOf: (value: Value): number => {
      const key = keyOf(value);
      let place = places.get(key);
      if (place === undefined) {
        place = values.push(value) - 1;
        places.set(key, place);
      }
      return place;
    },
    values,
  };
};

/** The message, and the parts of it that the browser hands over without a copy. */
export const packResponse = (
  response: WorkerResponse,
): { readonly message: PackedResponse; readonly transfer: ArrayBuffer[] } => {
  if (
    response.kind !== "repair-analysis-complete" ||
    response.analysis.kind === "manual"
  ) {
    return { message: response, transfer: [] };
  }

  const { analysis } = response;
  const assumptionKinds = createTable((kind: RepairAssumptionKind) => kind);
  const editKinds = createTable((kinds: readonly SyntaxEditKind[]) => kinds.join());
  const replacements = createTable((text: string) => text);

  const pack = ({ assumptions, edits, ...rest }: RepairCandidate): PackedCandidate => {
    const assumptionRows = new Uint32Array(assumptions.length * ASSUMPTION_WIDTH);
    assumptions.forEach(({ endOffset, kind, startOffset }, index) => {
      const row = index * ASSUMPTION_WIDTH;
      assumptionRows[row] = startOffset;
      assumptionRows[row + 1] = endOffset;
      assumptionRows[row + 2] = assumptionKinds.placeOf(kind);
    });
    const editRows = new Uint32Array(edits.length * EDIT_WIDTH);
    edits.forEach(({ endOffset, kinds, replacement, startOffset }, index) => {
      const row = index * EDIT_WIDTH;
      editRows[row] = startOffset;
      editRows[row + 1] = endOffset;
      editRows[row + 2] = editKinds.placeOf(kinds);
      editRows[row + 3] = replacements.placeOf(replacement);
    });
    return { ...rest, assumptionRows, editRows };
  };

  const isAmbiguous = analysis.kind === "ambiguous";
  const candidates = (isAmbiguous ? analysis.choices : [analysis.candidate]).map(pack);
  return {
    message: {
      ...response,
      analysis: isAmbiguous
        ? { kind: analysis.kind, manualGuidance: analysis.manualGuidance }
        : { kind: analysis.kind },
      candidates,
      kind: "packed-analysis",
      tables: {
        assumptionKinds: assumptionKinds.values,
        editKinds: editKinds.values,
        replacements: replacements.values,
      },
    },
    transfer: candidates.flatMap(({ assumptionRows, editRows }) => [
      assumptionRows.buffer,
      editRows.buffer,
    ]),
  };
};

/** For a place that the packing has filled. */
const at = <Value>(list: ArrayLike<Value>, index: number): Value => {
  const value = list[index];
  if (value === undefined) throw new Error("A packed repair is not complete.");
  return value;
};

/** Work that can be left after each step, and that ends with its result. */
type Steps<Result> = Generator<undefined, Result>;

/** So many objects take the page about 30 ms. */
const ROWS_PER_STEP = 200_000;

/**
 * Makes one object for each row. Choices have most of their rows in common, so they
 * share the objects of the first choice.
 */
const createUnpacker = <Item>(
  width: number,
  toItem: (rows: Rows, row: number) => Item,
): ((rows: Rows) => Steps<readonly Item[]>) => {
  let first: { readonly items: readonly Item[]; readonly rows: Rows } | null = null;

  return function* (rows) {
    const count = rows.length / width;
    const known = first;
    if (known === null) {
      // Its size is known, so that it is not copied while it grows.
      const items = new Array<Item>(count);
      for (let index = 0; index < count; index += 1) {
        items[index] = toItem(rows, index * width);
        if (index % ROWS_PER_STEP === ROWS_PER_STEP - 1) yield;
      }
      first = { items, rows };
      return items;
    }

    // Nearly all of them stand in one row at the start, which is copied at once.
    let same = 0;
    while (same < rows.length && known.rows[same] === rows[same]) same += 1;
    const items = known.items.slice(0, Math.floor(same / width));
    for (let index = items.length; index < count; index += 1) {
      const row = index * width;
      let isKnown = row < known.rows.length;
      for (let column = row; isKnown && column < row + width; column += 1) {
        isKnown = known.rows[column] === rows[column];
      }
      items.push(isKnown ? at(known.items, index) : toItem(rows, row));
    }
    return items;
  };
};

/** Gives the response as the worker made it. */
function* unpack(message: PackedResponse): Steps<WorkerResponse> {
  if (message.kind !== "packed-analysis") return message;

  const { analysis: packed, candidates, tables, ...rest } = message;
  const unpackAssumptions = createUnpacker(
    ASSUMPTION_WIDTH,
    (rows, row): RepairAssumption => ({
      endOffset: at(rows, row + 1),
      kind: at(tables.assumptionKinds, at(rows, row + 2)),
      startOffset: at(rows, row),
    }),
  );
  const unpackEdits = createUnpacker(EDIT_WIDTH, (rows, row): SyntaxEdit => {
    const startOffset = at(rows, row);
    const endOffset = at(rows, row + 1);
    const replacement = at(tables.replacements, at(rows, row + 3));
    return {
      endOffset,
      kinds: at(tables.editKinds, at(rows, row + 2)),
      replacement,
      startOffset,
      type: typeOf(endOffset - startOffset, replacement),
    };
  });

  const choices: RepairCandidate[] = [];
  for (const { assumptionRows, editRows, ...candidate } of candidates) {
    const assumptions = yield* unpackAssumptions(assumptionRows);
    const edits = yield* unpackEdits(editRows);
    choices.push({ ...candidate, assumptions, edits });
  }
  return {
    ...rest,
    analysis:
      packed.kind === "ambiguous"
        ? { ...packed, choices }
        : { candidate: at(choices, 0), kind: packed.kind },
    kind: "repair-analysis-complete",
  };
}

/**
 * Hands the response over as the worker made it. A large one is made in several
 * steps, and the page can answer the user between them. Everything else is handed over
 * at once.
 */
export const unpackResponse = (
  message: PackedResponse,
  onReady: (response: WorkerResponse) => void,
): void => {
  const steps = unpack(message);
  const goOn = (): void => {
    const step = steps.next();
    if (step.done === true) onReady(step.value);
    else setTimeout(goOn);
  };
  goOn();
};

/** The verifier accepts no other type for these. */
const typeOf = (removed: number, replacement: string): SyntaxEdit["type"] =>
  removed === 0 ? "insert" : replacement === "" ? "remove" : "replace";
