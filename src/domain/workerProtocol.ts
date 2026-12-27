import type { Diagnostic } from "./diagnostics";
import type { RepairAnalysisResult, RepairEligibility } from "./repair";
import type { ResultDocument, ResultFormat } from "./result";
import type { TreeRow } from "./tree";
import type { SchemaReport } from "./workspace";

export interface WorkerSourceRevision {
  readonly revision: number;
  readonly text: string;
}

export type FormatOperation = "beautify" | "minify";

export type ConversionFormat = Extract<ResultFormat, "yaml" | "xml" | "csv">;

/** A newer job replaces only an older job of the same kind. */
export type JobKind =
  | "source"
  | "action"
  | "analysis"
  | "schema"
  | "edit-check"
  | "repair-check"
  | "tree";

export type WorkerRequest =
  | {
      readonly id: string;
      readonly kind: "set-source";
      readonly source: WorkerSourceRevision;
    }
  | {
      readonly id: string;
      readonly kind: "format";
      readonly operation: FormatOperation;
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "analyze-repair";
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "convert";
      readonly format: ConversionFormat;
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "validate-schema";
      readonly revision: number;
      readonly schemaText: string;
    }
  | {
      readonly id: string;
      readonly kind: "validate-result";
      readonly result: ResultDocument;
    }
  | {
      readonly id: string;
      readonly kind: "tree-rows";
      readonly text: string;
    };

export type WorkerResponse =
  | {
      readonly diagnostics: readonly Diagnostic[];
      readonly eligibility: RepairEligibility;
      /** Some errors may only follow from others, and `diagnostics` may lack them. */
      readonly hasUncertainErrors: boolean;
      readonly id: string;
      readonly kind: "source-validated";
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "format-complete";
      readonly result: ResultDocument;
      readonly revision: number;
    }
  | {
      readonly analysis: RepairAnalysisResult;
      readonly id: string;
      readonly kind: "repair-analysis-complete";
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "conversion-complete";
      readonly result: ResultDocument;
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "schema-validation-complete";
      readonly report: SchemaReport;
      readonly revision: number;
    }
  | {
      readonly id: string;
      readonly kind: "result-validation-complete";
      readonly result: ResultDocument;
      readonly valid: boolean;
    }
  | {
      readonly id: string;
      readonly kind: "tree-rows-complete";
      /** Null when the text is not valid JSON. */
      readonly rows: readonly TreeRow[] | null;
    }
  | {
      readonly id: string;
      readonly kind: "failed";
      readonly message: string;
      readonly revision?: number;
      /** Added by the worker client: the job that ended. */
      readonly job?: JobKind;
    };
