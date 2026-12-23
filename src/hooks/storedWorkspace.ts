/**
 * The saved record: what goes into browser storage and how it is read back.
 * A stored value is untrusted: it can be broken or written by an older version.
 */

import type {
  ResultDocument,
  ResultFormat,
  ResultSourceAction,
} from "../domain/result";
import {
  INITIAL_WORKSPACE_STATE,
  type StoredWorkspace,
  type WorkspaceState,
} from "../domain/workspace";
import { exceedsSizeLimit } from "../lib/size";

const FORMATS: Readonly<Record<ResultFormat, true>> = {
  json: true,
  yaml: true,
  xml: true,
  csv: true,
};

const ACTIONS: Readonly<Record<ResultSourceAction, true>> = {
  beautify: true,
  minify: true,
  repair: true,
  "convert-yaml": true,
  "convert-xml": true,
  "convert-csv": true,
  "schema-check": true,
};

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const parseResult = (value: unknown): StoredWorkspace["result"] => {
  if (!isObject(value)) return null;
  const { action, format, text } = value;
  if (
    typeof text !== "string" ||
    typeof format !== "string" ||
    typeof action !== "string" ||
    !Object.hasOwn(FORMATS, format) ||
    !Object.hasOwn(ACTIONS, action)
  ) {
    return null;
  }
  return {
    action: action as ResultDocument["action"],
    format: format as ResultDocument["format"],
    text,
  };
};

/** Null when nothing usable is stored. A broken part is dropped alone. */
export const parseStoredWorkspace = (value: unknown): StoredWorkspace | null => {
  if (!isObject(value)) return null;
  const { input, result, schemaText, isExample, isCleared } = value;
  if (typeof input !== "string" || exceedsSizeLimit(input)) return null;
  return {
    input,
    result: parseResult(result),
    schemaText: typeof schemaText === "string" ? schemaText : "",
    isExample: isExample === true,
    isCleared: isCleared === true,
  };
};

export const toStoredWorkspace = (state: WorkspaceState): StoredWorkspace => ({
  input: state.input,
  result:
    state.result === null
      ? null
      : {
          action: state.result.action,
          format: state.result.format,
          text: state.result.text,
        },
  schemaText: state.schemaText,
  isExample: state.isExample,
  isCleared: state.isCleared,
});

export const restoreWorkspace = (stored: StoredWorkspace): WorkspaceState => {
  // Revisions count per session, so a restored document is the first one.
  const revision = 1;
  return {
    ...INITIAL_WORKSPACE_STATE,
    revision,
    input: stored.input,
    inputSize: stored.input.length,
    result: stored.result === null ? null : { ...stored.result, revision },
    schemaText: stored.schemaText,
    isExample: stored.isExample,
    isCleared: stored.isCleared,
  };
};
