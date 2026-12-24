import "@testing-library/jest-dom/vitest";

import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  click,
  FakeWorker,
  renderApp,
  setupAppTest,
  upload,
} from "../helpers/appHarness";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 30_000 });
setupAppTest();

const DRAFT_07 = "http://json-schema.org/draft-07/schema#";
const DRAFT_2020 = "https://json-schema.org/draft/2020-12/schema";
const PLAIN_VALID = "JSON is valid against the schema.";

const report = () => screen.getByRole("status", { name: "Schema check result" });

const typeSchema = (text: string): void => {
  fireEvent.change(screen.getByPlaceholderText(/paste or upload a json schema/i), {
    target: { value: text },
  });
};

const open = async (input?: string) => {
  const view = await renderApp();
  if (input !== undefined) await upload(view.container, input);
  await click("Schema");
  return view;
};

const check = async (schema: string): Promise<void> => {
  typeSchema(schema);
  await click("Check Schema");
};

describe("schema check states", () => {
  it("starts as not checked", async () => {
    await open();

    expect(report()).toHaveTextContent("Not checked yet.");
  });

  it("shows checking while the answer is pending, then valid", async () => {
    await open();
    FakeWorker.held = true;

    await check('{"type":"object"}');
    expect(report()).toHaveTextContent("Checking…");

    await FakeWorker.flush();
    expect(report()).toHaveTextContent("Valid");
    expect(report()).toHaveTextContent(PLAIN_VALID);
    expect(report()).toHaveTextContent("Draft used: 2020-12");
  });

  it("shows invalid with the data path", async () => {
    await open();

    await check('{"properties":{"name":{"type":"number"}}}');

    expect(report()).toHaveTextContent("Invalid");
    expect(report()).toHaveTextContent("must be number at /name");
    expect(report()).not.toHaveTextContent(PLAIN_VALID);
  });

  it.each([
    ["not JSON", "{bad", "The schema is not valid JSON."],
    ["not a schema", '{"type":"strin"}', "The schema is not a valid 2020-12 schema"],
    ["a list", "[1]", "A schema must be an object, true or false."],
    ["a broken $ref", '{"$ref":"#/$defs/none"}', "The schema could not be used"],
    ["async", '{"$async":true,"type":"string"}', '"$async" schemas are not supported.'],
    [
      "draft-06",
      '{"$schema":"http://json-schema.org/draft-06/schema#"}',
      'This schema draft is not supported: "http://json-schema.org/draft-06/schema#". Use draft-04, draft-07 or 2020-12.',
    ],
  ])("shows an error for a schema that is %s", async (_name, schema, message) => {
    await open();

    await check(schema);

    expect(report()).toHaveTextContent("Check failed");
    expect(report()).toHaveTextContent(message);
    expect(report()).not.toHaveTextContent(PLAIN_VALID);
  });

  it("shows a stopped worker in the drawer, not in the result panel", async () => {
    await open();
    FakeWorker.held = true;
    await check('{"type":"object"}');

    await FakeWorker.crash();

    expect(report()).toHaveTextContent("Check failed");
    expect(report()).toHaveTextContent("The background worker stopped. Try again.");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("schema drafts", () => {
  it.each([DRAFT_2020, `${DRAFT_2020}#`, undefined])(
    "uses 2020-12 keywords with $schema %s",
    async ($schema) => {
      await open("[1]");

      await check(JSON.stringify({ $schema, prefixItems: [{ type: "string" }] }));

      expect(report()).toHaveTextContent("must be string at /0");
      expect(report()).toHaveTextContent("Draft used: 2020-12");
    },
  );

  it.each([DRAFT_07, "https://json-schema.org/draft-07/schema"])(
    "uses draft-07 keywords with $schema %s",
    async ($schema) => {
      await open('["a",2]');

      await check(
        JSON.stringify({
          $schema,
          items: [{ type: "string" }],
          additionalItems: false,
        }),
      );

      expect(report()).toHaveTextContent("Invalid");
      expect(report()).toHaveTextContent("Draft used: draft-07");
    },
  );

  it("uses draft-04 keywords with its $schema", async () => {
    await open("5");

    await check(
      JSON.stringify({
        $schema: "http://json-schema.org/draft-04/schema#",
        maximum: 5,
        exclusiveMaximum: true,
      }),
    );

    expect(report()).toHaveTextContent("Invalid");
    expect(report()).toHaveTextContent("Draft used: draft-04");
  });

  it("accepts the same $id twice", async () => {
    await open();
    const schema = '{"$id":"https://example.com/a","type":"object"}';

    await check(schema);
    await click("Check Schema");

    expect(report()).toHaveTextContent(PLAIN_VALID);
  });

  it("does not take inherited names for keys of the input", async () => {
    await open("{}");

    await check('{"required":["toString"]}');

    expect(report()).toHaveTextContent("Invalid");
  });
});

describe("schema warnings", () => {
  it.each([
    [
      "a large number in the schema",
      "9007199254740992",
      '{"const":9007199254740993}',
      "The schema has a number that cannot be held exactly: 9007199254740993 (read as 9007199254740992).",
    ],
    [
      "a duplicate key in the schema",
      "1",
      '{"const":2,"const":1}',
      'The schema has the key "const" more than once. Only the last value was used.',
    ],
    [
      "a duplicate key in the input",
      '{"a":1,"a":2}',
      '{"type":"object"}',
      'The input has the key "a" more than once. Only the last value was checked.',
    ],
    [
      "a long decimal in the input",
      "[0.10000000000000000001]",
      "true",
      "The input has a number that cannot be held exactly: 0.10000000000000000001 (read as 0.1).",
    ],
  ])("warns about %s", async (_name, input, schema, warning) => {
    await open(input);

    await check(schema);

    expect(report()).toHaveTextContent("Valid with warnings");
    expect(report()).toHaveTextContent(warning);
    expect(report()).not.toHaveTextContent(PLAIN_VALID);
  });

  it("does not warn about exact numbers in another spelling", async () => {
    await open("[1.0,1e3,-0,0.1,9007199254740992,1.5E-7]");

    await check("true");

    expect(report()).toHaveTextContent(PLAIN_VALID);
  });

  it("keeps the warnings of input that does not match", async () => {
    await open('{"a":1,"a":2}');

    await check('{"type":"array"}');

    expect(report()).toHaveTextContent("Invalid");
    expect(report()).toHaveTextContent('the key "a" more than once');
  });
});

describe("late schema answers", () => {
  const startHeldCheck = async () => {
    const view = await open();
    FakeWorker.held = true;
    await check('{"type":"array"}');
    return view;
  };

  it("ignores the answer for an edited schema", async () => {
    await startHeldCheck();

    typeSchema('{"type":"object"}');
    expect(report()).toHaveTextContent("Not checked yet.");

    await FakeWorker.flush();
    expect(report()).toHaveTextContent("Not checked yet.");
  });

  it("ignores the answer for a changed input", async () => {
    const { container } = await startHeldCheck();

    await upload(container, "[1]");
    await FakeWorker.flush();
    await FakeWorker.flush();

    expect(report()).toHaveTextContent("Not checked yet.");
  });

  it("answers only the newest check", async () => {
    await startHeldCheck();
    typeSchema('{"type":"object"}');
    await click("Check Schema");

    await FakeWorker.flush();

    expect(report()).toHaveTextContent(PLAIN_VALID);
  });

  it("drops the verdict when the schema is cleared", async () => {
    await open();
    await check('{"type":"array"}');

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear schema" }));
      await Promise.resolve();
    });

    expect(report()).toHaveTextContent("Not checked yet.");
    expect(report()).not.toHaveTextContent("Invalid");
  });
});
