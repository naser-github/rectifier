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
  /** One more comma between two properties, or behind the last one. */
  | "extra-comma"
  /** One `;` behind the whole document. */
  | "final-semicolon"
  /** Between two values, or at the end of the input. */
  | "missing-closing-delimiter"
  | "missing-colon"
  | "missing-comma"
  /** `{"a":[1}` to `{"a":[1]}`: in front of the closer of an outer container. */
  | "missing-inner-delimiter"
  | "trailing-comma"
  /** `=` or `=>` to `:`. */
  | "wrong-colon"
  /** `;` to `,`. */
  | "wrong-comma"
  | FormChangeKind
  | OuterChangeKind
  | StructureChangeKind
  | TextChangeKind;

/** Another way to write one name or number. */
export type FormChangeKind =
  /** `.5` to `0.5`, or `+1` to `1`. Every digit stays. */
  | "number-form"
  /** `{a:1}` to `{"a":1}`. */
  | "unquoted-name";

/** Characters around the values that hold no data. */
export type OuterChangeKind =
  /** An invisible mark at the start of the input. */
  | "byte-order-mark"
  /** A line of Markdown that marks the whole input as code. */
  | "code-fence"
  /** U+00A0 to a normal space. */
  | "non-breaking-space";

/** Changes to one text and its quotes. Its decoded characters stay the same. */
export type TextChangeKind =
  /** A raw tab, for example. Never a line break. */
  | "control-character"
  /** `\'` to `'`. JSON does not know this escape. */
  | "escaped-single-quote"
  /** Curly quotes or backticks around a text. */
  | "other-quote-delimiters"
  | "single-quote-delimiters"
  /** `"` to `\"`, in a text that other quotes surround. */
  | "unescaped-double-quote";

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
