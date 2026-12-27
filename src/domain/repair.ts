export type RepairEligibility =
  | {
      readonly diagnosticCode: string;
      readonly isEligible: true;
      readonly ruleId: string;
    }
  | {
      readonly diagnosticCode: string;
      readonly isEligible: false;
      readonly reason: "unsupported-diagnostic" | "ambiguous-syntax" | "valid-json";
    };

export type SyntaxEditType = "insert" | "remove" | "replace";

/** What a change repairs. The verifier has one check for each. */
export type SyntaxEditKind =
  | "missing-closing-delimiter"
  | "missing-colon"
  | "missing-comma"
  | "single-quote-delimiters"
  | "trailing-comma"
  | StructureChangeKind;

/**
 * The closed list of changes that add a container. All edits of such a change
 * carry its kind.
 */
export type StructureChangeKind =
  /** `{"a":1 2}` to `{"a":[1, 2]}`. */
  | "last-values-to-array"
  /** `{"a":1 2}` to `[{"a":1}, 2]`. */
  | "object-and-value-to-array"
  /** `"a" 1` to `["a", 1]`. */
  | "pair-to-array"
  /** `"a" 1` to `{"a": 1}`. */
  | "pair-to-object";

export interface SyntaxEdit {
  readonly endOffset: number;
  /** Two or more when changes at one place are joined, in the order of the text. */
  readonly kinds: readonly SyntaxEditKind[];
  readonly replacement: string;
  readonly startOffset: number;
  readonly type: SyntaxEditType;
}

export type RepairVerificationResult =
  | {
      readonly dataPreserved: true;
      /**
       * "exact-source": every value is written as before. "same-meaning": a
       * value is written in another way, and means the same.
       */
      readonly preservation: "exact-source" | "same-meaning";
      readonly result: "verified";
    }
  | {
      /** Not proven: the data is the same only if every assumption is right. */
      readonly dataPreserved: false;
      readonly preservation: "with-assumptions";
      readonly result: "verified";
    }
  | {
      readonly dataPreserved: false;
      readonly reason: string;
      readonly result: "rejected";
    };

export interface RepairCandidate {
  readonly edits: readonly SyntaxEdit[];
  readonly id: string;
  readonly repairedText: string;
  readonly summary: string;
  readonly verification: RepairVerificationResult;
  /** "cut-file": closers were added at the end of the input. */
  readonly warning?: "cut-file";
}

export type RepairAnalysisResult =
  | {
      readonly candidate: RepairCandidate;
      readonly kind: "safe";
    }
  | {
      readonly choices: readonly RepairCandidate[];
      readonly kind: "ambiguous";
      readonly manualGuidance: string;
    }
  | {
      readonly guidance: string;
      readonly kind: "manual";
      readonly reason:
        | "unsupported-syntax"
        | "unsafe-change"
        | "unverified"
        | "valid-json";
    };
