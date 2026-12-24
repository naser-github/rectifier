import { useCallback } from "react";
import type { WorkspaceAction } from "../domain/workspace";
import type { WorkerClient } from "./useWorkerClient";

export interface ProcessingActions {
  readonly beautify: () => void;
  readonly minify: () => void;
  readonly convertToYaml: () => void;
  readonly convertToXml: () => void;
  readonly convertToCsv: () => void;
  readonly validateSchema: (schemaText: string) => void;
}

/**
 * Provides action callbacks for processing actions (format, convert, schema).
 * These actions require an up-to-date source revision to operate on.
 */
export function useProcessingActions(
  client: WorkerClient,
  revision: number,
  dispatch: React.Dispatch<WorkspaceAction>,
): ProcessingActions {
  const beautify = useCallback((): void => {
    dispatch({ type: "CLEAR_RESULT_ERROR" });
    client.format(revision, "beautify");
  }, [client, revision, dispatch]);

  const minify = useCallback((): void => {
    dispatch({ type: "CLEAR_RESULT_ERROR" });
    client.format(revision, "minify");
  }, [client, revision, dispatch]);

  const convertToYaml = useCallback((): void => {
    dispatch({ type: "CLEAR_RESULT_ERROR" });
    client.convert(revision, "yaml");
  }, [client, revision, dispatch]);

  const convertToXml = useCallback((): void => {
    dispatch({ type: "CLEAR_RESULT_ERROR" });
    client.convert(revision, "xml");
  }, [client, revision, dispatch]);

  const convertToCsv = useCallback((): void => {
    dispatch({ type: "CLEAR_RESULT_ERROR" });
    client.convert(revision, "csv");
  }, [client, revision, dispatch]);

  const validateSchema = useCallback(
    (schemaText: string): void => {
      dispatch({ type: "CLEAR_RESULT_ERROR" });
      dispatch({ type: "SET_SCHEMA_CHECKING" });
      client.validateSchema(revision, schemaText);
    },
    [client, revision, dispatch],
  );

  return {
    beautify,
    minify,
    convertToYaml,
    convertToXml,
    convertToCsv,
    validateSchema,
  };
}
