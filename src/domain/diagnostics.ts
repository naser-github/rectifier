export type DiagnosticSeverity = "error" | "warning";

export type DiagnosticReliability = "confirmed" | "uncertain-follow-on";

/**
 * "blocked": a repair rule fits this error, but other errors in the document
 * need a manual fix before Repair JSON can run.
 * "likely": only a repair that rests on an assumption fits this error.
 */
export type DiagnosticRepairState =
  | "blocked"
  | "eligible"
  | "likely"
  | "manual"
  | "not-applicable";

/** A large document can hold a million errors; only the first ones are listed. */
export const MAX_DIAGNOSTICS = 10_000;

export interface SourcePosition {
  readonly column: number;
  readonly line: number;
  readonly offset: number;
}

export interface Diagnostic {
  readonly code: string;
  /** One or two sentences on what is wrong. */
  readonly explanation?: string;
  readonly message: string;
  readonly position: SourcePosition;
  readonly reliability: DiagnosticReliability;
  readonly repairState: DiagnosticRepairState;
  readonly severity: DiagnosticSeverity;
}
