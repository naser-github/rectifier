import { useEffect, useState } from "react";

import type { ResultDocument } from "../domain/result";
import type {
  ConversionFormat,
  FormatOperation,
  WorkerRequest,
  WorkerResponse,
  WorkerSourceRevision,
} from "../domain/workerProtocol";

/**
 * Minimal injectable boundary for the background worker so tests can substitute
 * a fake without a real browser Worker.
 */
export interface WorkerLike {
  onmessage: ((event: { data: WorkerResponse }) => void) | null;
  post(request: WorkerRequest): void;
  terminate(): void;
}

export type ValidationPurpose = "edit" | "repair";

/** A newer job replaces only an older job of the same kind. */
type JobKind =
  | "source"
  | "action"
  | "analysis"
  | "schema"
  | "edit-check"
  | "repair-check"
  | "tree";

export type WorkerResponseHandler = (response: WorkerResponse) => void;

export interface WorkerClient {
  analyzeRepair(source: WorkerSourceRevision): string;
  buildTree(text: string): string;
  convert(revision: number, format: ConversionFormat): string;
  dispose(): void;
  format(revision: number, operation: FormatOperation): string;
  /** Drops the answers of every running job. */
  invalidate(): void;
  setResponseHandler(handler: WorkerResponseHandler): void;
  setSource(source: WorkerSourceRevision): string;
  validateResult(result: ResultDocument, purpose?: ValidationPurpose): string;
  validateSchema(revision: number, schemaText: string): string;
}

/**
 * Starts the worker on the first request and starts a new one after
 * `terminate()`. React Strict Mode runs effect cleanup once and then keeps the
 * same state, and it also runs state initializers twice. A lazy worker survives
 * the first and leaves no orphan from the second.
 */
export const createLazyWorker = (createWorker: () => WorkerLike): WorkerLike => {
  let worker: WorkerLike | null = null;

  const lazy: WorkerLike = {
    onmessage: null,
    post(request: WorkerRequest): void {
      if (worker === null) {
        worker = createWorker();
        worker.onmessage = (event): void => {
          lazy.onmessage?.(event);
        };
      }
      worker.post(request);
    },
    terminate(): void {
      worker?.terminate();
      worker = null;
    },
  };

  return lazy;
};

/**
 * Creates a job- and revision-tracked client over an injected {@link WorkerLike}.
 * It assigns monotonically increasing job ids, tracks the current revision and
 * one pending job per kind, and drops responses from superseded jobs or
 * revisions so only the latest result is surfaced.
 */
export const createWorkerClient = (
  worker: WorkerLike,
  onResponse: WorkerResponseHandler,
): WorkerClient => {
  let nextJobSequence = 0;
  const pendingJobs = new Map<JobKind, string>();
  let currentRevision = -1;
  let responseHandler = onResponse;

  const allocateJobId = (kind: JobKind): string => {
    nextJobSequence += 1;
    const jobId = `job-${String(nextJobSequence)}`;
    pendingJobs.set(kind, jobId);
    return jobId;
  };

  const handleMessage = (event: { data: WorkerResponse }): void => {
    const response = event.data;

    const pending = [...pendingJobs].find(([, id]) => id === response.id);
    if (pending === undefined) {
      return;
    }
    pendingJobs.delete(pending[0]);

    if ("revision" in response && response.revision < currentRevision) {
      return;
    }

    responseHandler(response);
  };

  // Attached on every post so that a client stays usable after `dispose()`.
  const post = (request: WorkerRequest): void => {
    worker.onmessage = handleMessage;
    worker.post(request);
  };

  return {
    setSource(source: WorkerSourceRevision): string {
      currentRevision = source.revision;
      const id = allocateJobId("source");
      post({ id, kind: "set-source", source });
      return id;
    },
    analyzeRepair(source: WorkerSourceRevision): string {
      const id = allocateJobId("analysis");
      post({ id, kind: "analyze-repair", source });
      return id;
    },
    buildTree(text: string): string {
      const id = allocateJobId("tree");
      post({ id, kind: "tree-rows", text });
      return id;
    },
    validateResult(result: ResultDocument, purpose = "edit"): string {
      const id = allocateJobId(purpose === "edit" ? "edit-check" : "repair-check");
      post({ id, kind: "validate-result", result });
      return id;
    },
    format(revision: number, operation: FormatOperation): string {
      const id = allocateJobId("action");
      post({ id, kind: "format", operation, revision });
      return id;
    },
    convert(revision: number, conversionFormat: ConversionFormat): string {
      const id = allocateJobId("action");
      post({ id, kind: "convert", format: conversionFormat, revision });
      return id;
    },
    validateSchema(revision: number, schemaText: string): string {
      const id = allocateJobId("schema");
      post({ id, kind: "validate-schema", revision, schemaText });
      return id;
    },
    invalidate(): void {
      pendingJobs.clear();
    },
    setResponseHandler(handler: WorkerResponseHandler): void {
      responseHandler = handler;
    },
    dispose(): void {
      worker.onmessage = null;
      worker.terminate();
    },
  };
};

export interface UseWorkerClientOptions {
  readonly createWorker: () => WorkerLike;
  readonly onResponse: WorkerResponseHandler;
}

/**
 * React binding around {@link createWorkerClient}. It creates one worker for the
 * component lifetime, keeps the response handler current, and terminates the
 * worker on unmount.
 */
export const useWorkerClient = ({
  createWorker,
  onResponse,
}: UseWorkerClientOptions): WorkerClient => {
  // Lazy initializer runs once, giving one worker for the component lifetime.
  const [client] = useState<WorkerClient>(() =>
    createWorkerClient(createLazyWorker(createWorker), onResponse),
  );

  // Keep the latest handler on the client without recreating the worker.
  useEffect(() => {
    client.setResponseHandler(onResponse);
  }, [client, onResponse]);

  useEffect(() => {
    return () => {
      client.dispose();
    };
  }, [client]);

  return client;
};
