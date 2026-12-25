/**
 * Ajv, corrected where it would give a verdict the draft does not allow, and
 * made to refuse what it cannot check.
 */
import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020";
import { _, Name, not } from "ajv/dist/compile/codegen";
import { evaluatedPropsToName } from "ajv/dist/compile/util";
import { KeywordCxt } from "ajv/dist/compile/validate";
import Ajv04 from "ajv-draft-04";
import addFormats from "ajv-formats";
import type { SchemaDraft } from "../domain/workspace";

type Validator = InstanceType<typeof Ajv> | InstanceType<typeof Ajv2020>;
type KeywordCode = (cxt: KeywordCxt) => void;

/** Thrown when no verdict can be trusted. */
export class UnsupportedSchema extends Error {
  constructor(what: string) {
    super(`The schema could not be checked: ${what} is not supported.`);
  }
}

// Ajv records what a branch evaluated in variables that it declares inside the
// branch's `if`, so a failed branch loses what was evaluated before it. Declare
// them first.
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with `this` below
const mergeValid = KeywordCxt.prototype.mergeValidEvaluated;
KeywordCxt.prototype.mergeValidEvaluated = function (this: KeywordCxt, branch, valid) {
  const { it, gen } = this;
  if (it.opts.unevaluated) {
    if (it.props !== true && !(it.props instanceof Name)) {
      it.props = evaluatedPropsToName(gen, it.props);
    }
    if (it.items !== true && !(it.items instanceof Name)) {
      it.items = gen.var("items", it.items ?? 0);
    }
  }
  return mergeValid.call(this, branch, valid);
};

/** Replaces the code of a keyword and keeps its place in the order of keywords. */
const rewrite = (
  ajv: Validator,
  keyword: string,
  write: (original: KeywordCode) => KeywordCode,
): void => {
  const rule = ajv.RULES.all[keyword];
  if (typeof rule !== "object") return;
  const { definition } = rule;
  const original: KeywordCode = (cxt) => {
    if ("code" in definition) definition.code(cxt);
  };
  rule.definition = { ...definition, code: write(original) };
};

/** A finite number as an integer and a power of ten, both exact. */
const toDecimal = (value: number): readonly [bigint, number] => {
  const [mantissa = "", exponent = "0"] = String(value).split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  return [BigInt(whole + fraction), Number(exponent) - fraction.length];
};

/** Decides on the decimal forms: 19.99 is a multiple of 0.01. */
const isMultipleOf = (value: number, divisor: number): boolean => {
  if (!Number.isFinite(value) || !Number.isFinite(divisor)) {
    throw new UnsupportedSchema("multipleOf with a number this large");
  }
  const [digits, power] = toDecimal(value);
  const [divisorDigits, divisorPower] = toDecimal(divisor);
  const least = Math.min(power, divisorPower);
  return (
    (digits * 10n ** BigInt(power - least)) %
      (divisorDigits * 10n ** BigInt(divisorPower - least)) ===
    0n
  );
};

/**
 * `if` as 2020-12 has it: what it evaluated counts only when it passes, also
 * when there is no `then` or `else`.
 */
const writeIf: KeywordCode = (cxt) => {
  const { gen, parentSchema } = cxt;
  const passed = gen.name("_valid");
  const condition = cxt.subschema(
    { keyword: "if", compositeRule: true, createErrors: false, allErrors: false },
    passed,
  );
  cxt.mergeValidEvaluated(condition, passed);
  cxt.reset();

  const valid = gen.let("valid", true);
  const ifClause = gen.let("ifClause");
  cxt.setParams({ ifClause });
  for (const [keyword, when] of [
    ["then", passed],
    ["else", not(passed)],
  ] as const) {
    if (parentSchema[keyword] === undefined) continue;
    gen.if(when, () => {
      const clauseValid = gen.name("_valid");
      const clause = cxt.subschema({ keyword }, clauseValid);
      gen.assign(valid, clauseValid);
      cxt.mergeValidEvaluated(clause, valid);
      gen.assign(ifClause, _`${keyword}`);
    });
  }
  cxt.pass(valid, () => {
    cxt.error(true);
  });
};

/** Makes a 2020-12 validator refuse or ignore what it gets wrong. */
const correct2020 = (ajv: Validator): void => {
  // Not 2020-12 keywords, though Ajv obeys them.
  ajv.removeKeyword("$recursiveRef").removeKeyword("$recursiveAnchor");
  ajv.removeKeyword("dependencies");

  // Ajv resolves it wrongly. This also covers the meta-schemas, which use it.
  rewrite(ajv, "$dynamicRef", () => () => {
    throw new UnsupportedSchema("$dynamicRef");
  });
  // Without $dynamicRef it only names a schema, which Ajv does while reading ids.
  rewrite(ajv, "$dynamicAnchor", () => () => undefined);

  rewrite(ajv, "if", () => writeIf);

  // `contains` marks no items, or all of them: neither is what 2020-12 says.
  const used = new Set<string>();
  for (const keyword of ["contains", "unevaluatedItems"]) {
    rewrite(ajv, keyword, (original) => (cxt) => {
      used.add(keyword);
      if (used.size === 2) {
        throw new UnsupportedSchema("contains together with unevaluatedItems");
      }
      const { gen, data, it } = cxt;
      if (keyword === "unevaluatedItems" && it.items instanceof Name) {
        // The count is missing when no branch set it.
        it.items = gen.const(
          "count",
          _`${it.items} === true ? ${data}.length : ${it.items} || 0`,
        );
      }
      original(cxt);
    });
  }

  rewrite(ajv, "unevaluatedProperties", (original) => (cxt) => {
    const { gen, it } = cxt;
    if (it.props instanceof Name) {
      // "constructor" is not evaluated just because objects have it.
      it.props = gen.const(
        "evaluated",
        _`${it.props} && ${it.props} !== true ? Object.assign(Object.create(null), ${it.props}) : ${it.props}`,
      );
    }
    original(cxt);
  });
};

/** Ajv as it is: enough to check a schema against its meta-schema. */
const createPlain = (draft: SchemaDraft): Validator => {
  // ownProperties: "toString" is not a key of the input just because objects have it.
  const options = {
    allErrors: true,
    strict: false,
    ownProperties: true,
    logger: false as const,
  };
  let ajv: Validator;
  if (draft === "2020-12") {
    ajv = new Ajv2020(options);
  } else {
    // The option is marked deprecated.
    const older = { ...options, ignoreKeywordsWithRef: true };
    ajv = draft === "draft-04" ? new Ajv04(older) : new Ajv(older);
  }
  return addFormats(ajv);
};

/**
 * Returns the two validators for one schema of this draft. The meta-schema uses
 * $dynamicRef, so it is checked by a validator that is not corrected.
 */
export const createValidators = (
  draft: SchemaDraft,
): { readonly checker: Validator; readonly compiler: Validator } => {
  const compiler = createPlain(draft);
  // The checker has done this, and the compiler refuses the meta-schema.
  compiler.opts.validateSchema = false;
  rewrite(compiler, "multipleOf", () => (cxt) => {
    const test = cxt.gen.scopeValue("func", { ref: isMultipleOf });
    cxt.fail(_`!${test}(${cxt.data}, ${cxt.schemaCode})`);
  });
  if (draft === "2020-12") correct2020(compiler);
  return { checker: createPlain(draft), compiler };
};
