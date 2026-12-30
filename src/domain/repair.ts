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
  | RepairAssumptionKind
  | StructureChangeKind
  | TextChangeKind;

/**
 * What a likely repair can assume: the likely rules of PRD 8.5. A change of such
 * a kind is accepted only with a declared assumption of the same kind, and only
 * when the verifier has a check for it.
 */
export type RepairAssumptionKind =
  /** A comment is no data, so a space can take its place. */
  | "comment"
  /** Several documents belong in one list. */
  | "documents-to-array"
  /** A line break inside a text belongs to it. */
  | "line-break-in-text"
  /** A text ends at the end of its line. */
  | "missing-line-quote"
  /** A property name ends in front of its colon. */
  | "missing-name-quote"
  /** Properties without braces belong to one object. */
  | "missing-outer-braces"
  /** An unquoted property value is text. */
  | "plain-property-word"
  /** `True` means `true`. */
  | "python-word";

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

/**
 * One place where a likely repair reads unclear input in one way. What it writes
 * there is in the edits of the candidate, so the two can never disagree.
 */
export interface RepairAssumption {
  readonly kind: RepairAssumptionKind;
  /** The range of the original that it reads. */
  readonly startOffset: number;
  readonly endOffset: number;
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
  /** In the order of the text. Empty for a safe repair, and only for that. */
  readonly assumptions: readonly RepairAssumption[];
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
      /** The only repair, but it rests on assumptions. */
      readonly candidate: RepairCandidate;
      readonly kind: "likely";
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
