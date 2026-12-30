import { expect, test, type Locator, type Page } from "@playwright/test";

import type { RepairAnalysisResult } from "../src/domain/repair";
import type { WorkerRequest } from "../src/domain/workerProtocol";
import { likelyCandidate } from "../tests/fixtures/likelyCandidate";
import { assume, change } from "../tests/fixtures/madeUpLikelyRules";

const uploadAndRepair = async (page: Page, input: string): Promise<void> => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      buffer: Buffer.from(input),
      mimeType: "application/json",
      name: "input.json",
    });
  await expect(
    page.getByText("Repair can suggest a fix. Check it carefully.").first(),
  ).toBeVisible();
  await page.locator("button", { hasText: "Repair JSON" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
};

/**
 * The analysis is made up here, so the page gets a worker that answers with it. It
 * finds every result valid, as the real one does for these.
 */
const openRepair = async (
  page: Page,
  input: string,
  analysis: RepairAnalysisResult,
): Promise<void> => {
  await page.addInitScript((answer) => {
    class StubWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror = null;
      onmessageerror = null;
      postMessage(request: WorkerRequest): void {
        const reply = (data: object): void => {
          setTimeout(() => this.onmessage?.({ data: { id: request.id, ...data } }), 0);
        };
        if (request.kind === "set-source") {
          reply({
            diagnostics: [
              {
                code: "json.made-up",
                message: "A made-up error.",
                position: { column: 1, line: 1, offset: 0 },
                reliability: "confirmed",
                repairState: "likely",
                severity: "error",
              },
            ],
            eligibility: { diagnosticCode: "", isEligible: true, ruleId: "made-up" },
            hasUncertainErrors: false,
            kind: "source-validated",
            revision: request.source.revision,
          });
        } else if (request.kind === "analyze-repair") {
          reply({
            analysis: answer,
            kind: "repair-analysis-complete",
            revision: request.revision,
          });
        } else if (request.kind === "validate-result") {
          reply({
            kind: "result-validation-complete",
            result: request.result,
            valid: true,
          });
        }
      }
      terminate(): void {
        this.onmessage = null;
      }
    }
    Object.assign(window, { Worker: StubWorker });
  }, analysis);

  await uploadAndRepair(page, input);
};

const INPUT = `{
  "active": True, /* set by the old import, "b":2 */
  "email": "john@example.com  ,
  "city": "Dhaka"
}`;
const at = (text: string): number => INPUT.indexOf(text);
const COMMENT = '/* set by the old import, "b":2 */';
const EMAIL = '"john@example.com';
const emailEnd = at(EMAIL) + EMAIL.length;

const FEW = {
  candidate: likelyCandidate(
    INPUT,
    [
      change(at("True"), at("True") + 4, "true", "python-word"),
      change(at(COMMENT), at(COMMENT) + COMMENT.length, " ", "comment"),
      change(emailEnd, emailEnd, '"', "missing-line-quote"),
    ],
    [
      assume("python-word", at("True"), at("True") + 4),
      assume("comment", at(COMMENT), at(COMMENT) + COMMENT.length),
      assume("missing-line-quote", at(EMAIL), emailEnd),
    ],
    { summary: "This repair is right only if all 3 assumptions are right." },
  ),
  kind: "likely",
} as const satisfies RepairAnalysisResult;

/** Two meanings, and each rests on the same assumptions. */
const CHOICES: RepairAnalysisResult = {
  choices: ["Read it as one text", "Read it as two texts"].map((summary, index) =>
    likelyCandidate(
      INPUT,
      FEW.candidate.edits.map((edit) =>
        edit.startOffset === emailEnd
          ? change(emailEnd, emailEnd + index, '"', "missing-line-quote")
          : edit,
      ),
      FEW.candidate.assumptions,
      { id: `likely-${String(index)}`, summary },
    ),
  ),
  kind: "ambiguous",
  manualGuidance: "Or edit the text by hand.",
};

const LINE = `  {"a": True, "${"b".repeat(60)}": True}`;
const MANY_INPUT = `[\n${Array.from({ length: 500 }, () => LINE).join(",\n")}\n]`;
const starts = [...MANY_INPUT.matchAll(/True/gu)].map(({ index }) => index);
const MANY: RepairAnalysisResult = {
  candidate: likelyCandidate(
    MANY_INPUT,
    starts.map((start) => change(start, start + 4, "true", "python-word")),
    starts.map((start) => assume("python-word", start, start + 4)),
  ),
  kind: "likely",
};

/** Selects the first assumption of a box. Its row and its mark are in view then. */
const showFirst = async (page: Page, box = 0): Promise<void> => {
  const row = page
    .getByRole("dialog")
    .getByRole("region")
    .nth(box)
    .getByRole("button", { name: /^Assumption 1:/u });
  await row.focus();
  await page.keyboard.press("Enter");

  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ ratio: 0.9 });
  await expect(
    page.getByRole("group", { name: "Original input" }).locator("[data-focused]"),
  ).toBeInViewport({ ratio: 1 });
};

const expectNoDialogHorizontalOverflow = async (dialog: Locator): Promise<void> => {
  expect(
    await dialog.evaluate(
      (element) =>
        [element, ...element.querySelectorAll("*")].filter(
          (inner) =>
            inner.scrollWidth > inner.clientWidth + 1 &&
            ["auto", "scroll", "hidden"].includes(getComputedStyle(inner).overflowX) &&
            !inner.classList.contains("sr-only"),
        ).length,
    ),
  ).toBe(0);
};

for (const [width, height] of [
  [1440, 800],
  [320, 640],
] as const) {
  test.describe(`likely repair at ${String(width)} px`, () => {
    test.use({ viewport: { height, width } });

    test("shows a plain word assumption and accepts it by keyboard", async ({
      page,
    }) => {
      const input = '{"name":John}';
      await uploadAndRepair(page, input);

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      const assumption = dialog.getByRole("button", { name: /This word is text/ });
      await expect(assumption).toContainText("Before: John");
      await expect(assumption).toContainText('After: "John"');
      await expect(dialog.getByRole("heading")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(assumption).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(assumption).toHaveAttribute("aria-current", "true");
      const original = dialog.getByRole("group", { name: "Original input" });
      await expect(original.locator("[data-focused]")).toBeInViewport({ ratio: 1 });
      await expectNoDialogHorizontalOverflow(dialog);

      for (const control of [
        original,
        dialog.getByRole("group", { name: "Proposed result" }),
        dialog.getByRole("button", { name: "Reject" }),
        dialog.getByRole("button", { name: "Accept likely repair" }),
      ]) {
        await page.keyboard.press("Tab");
        await expect(control).toBeFocused();
      }
      await page.keyboard.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("region", { name: "Result view" })).toContainText(
        '{"name":"John"}',
      );
      if (width === 320) await page.getByRole("tab", { name: "Input" }).click();
      await expect(
        page.getByRole("region", { name: "Input JSON editor" }),
      ).toContainText(input);
    });

    test("names every assumption, and Accept applies it", async ({ page }) => {
      await openRepair(page, INPUT, FEW);

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      await expect(
        dialog.getByText("Rectifier had to assume something."),
      ).toBeVisible();
      await expect(dialog.getByRole("button", { name: /^Assumption/u })).toHaveCount(3);
      await expectNoDialogHorizontalOverflow(dialog);
      await expect(
        dialog.getByRole("button", { name: "Accept likely repair" }),
      ).toBeInViewport({ ratio: 1 });

      await dialog.getByRole("button", { name: "Accept likely repair" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("region", { name: "Result view" })).toContainText(
        '"active": true',
      );
    });

    test("goes to the last of 1,000 assumptions with the keyboard", async ({
      page,
    }) => {
      await openRepair(page, MANY_INPUT, MANY);

      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Last assumptions" }).focus();
      await page.keyboard.press("Enter");
      await expect(
        dialog.getByRole("button", { name: "Last assumptions" }),
      ).toBeFocused();
      const last = dialog.getByRole("button", { name: /^Assumption 1000:/u });
      await last.focus();
      await page.keyboard.press("Enter");

      await expect(last).toBeFocused();
      await expect(dialog.getByRole("status")).toHaveText(
        "The comparison shows line 501, column 79.",
      );
      const original = dialog.getByRole("group", { name: "Original input" });
      await expect(original.locator("[data-focused]")).toHaveText("True");
      await expect(original.locator("[data-focused]")).toBeInViewport({ ratio: 1 });

      await expect(last).toBeInViewport({ ratio: 0.9 });

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.locator("button", { hasText: "Repair JSON" })).toBeFocused();
    });

    test("shows the place of the first assumption, and the row stays in view", async ({
      page,
    }) => {
      await openRepair(page, MANY_INPUT, MANY);

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("status")).toHaveCSS("display", "block");
      await showFirst(page);
    });

    test("shows the last of 1,000 real comments, and removes them all", async ({
      page,
    }) => {
      const lines = Array.from(
        { length: 1_000 },
        (_, index) => `  {"id": True} // note ${String(index)}, old: [None]`,
      );
      await uploadAndRepair(page, `[\n${lines.join("\n")}\n]`);

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      await expect(
        dialog.getByText("Check all 2,000 assumptions before you accept."),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Last assumptions" }).click();
      const last = dialog.getByRole("button", { name: /^Assumption 2000:/u });
      await expect(last).toContainText("Before: // note 999, old: [None]");
      await expect(last).toContainText("After: a space");
      await last.click();
      await expect(
        dialog.getByRole("group", { name: "Original input" }).locator("[data-focused]"),
      ).toHaveText("//␠note␠999,␠old:␠[None]");

      await dialog.getByRole("button", { name: "Accept likely repair" }).click();
      const result = page.getByRole("region", { name: "Result view" });
      await expect(result).toContainText('{"id": true}');
      await expect(result).not.toContainText("note");
    });

    test("repairs four missing quotes and three missing commas at once", async ({
      page,
    }) => {
      const lines = [
        '  "name: "John",',
        '  "active": true',
        '  "contact": {',
        '    "email": "john@example.com',
        "  }",
        '  "roles": [',
        '    "editor',
        '    "viewer',
        "  ]",
      ];
      await uploadAndRepair(page, `{\n${lines.join("\n")}\n}`);

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      await expect(
        dialog.getByText("Check all 4 assumptions before you accept."),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", {
          name: /^Assumption 1: This property name ends before the colon\..*Line 2, column 3$/u,
        }),
      ).toContainText('After: "name"');
      await expect(
        dialog.getByRole("button", { name: /^Assumption 4: This text ends/u }),
      ).toContainText('After: "viewer"');

      await dialog.getByRole("button", { name: "Accept likely repair" }).click();
      const result = page.getByRole("region", { name: "Result view" });
      await expect(result).toContainText('"email": "john@example.com"');
    });

    test("puts three documents into one list", async ({ page }) => {
      await uploadAndRepair(page, '{"id": 1}\n{"id": 2, "ok": True}\n{"id": 3}\n');

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      const first = dialog.getByRole("button", {
        name: "Assumption 1: These documents belong in one list. Line 1, column 1",
      });
      await expect(first).toContainText('After: [{"id": 1},');
      await expect(dialog.getByRole("button", { name: /^Assumption/u })).toHaveCount(2);

      await first.focus();
      await page.keyboard.press("Enter");
      await expect(first).toBeFocused();
      const marksIn = (name: string) =>
        dialog.getByRole("group", { name }).locator("[data-focused]");
      await expect(marksIn("Proposed result")).toHaveText(["[", ",", ",", "]"]);
      await expect(marksIn("Original input").first()).toBeInViewport({ ratio: 1 });

      await dialog.getByRole("button", { name: "Accept likely repair" }).click();
      const result = page.getByRole("region", { name: "Result view" });
      await expect(result).toContainText('[{"id": 1},');
      await expect(result).toContainText('{"id": 2, "ok": true},');
      await expect(result).toContainText('{"id": 3}]');
    });

    test("adds the braces around properties", async ({ page }) => {
      await uploadAndRepair(page, '"name": "John",\n"age": 5\n');

      const dialog = page.getByRole("dialog", { name: "Review likely repair" });
      await expect(
        dialog.getByRole("button", {
          name: "Assumption 1: These properties belong to one object. Line 1, column 1",
        }),
      ).toContainText('After: {"name":␠"John",');
      await dialog.getByRole("button", { name: "Accept likely repair" }).click();
      const result = page.getByRole("region", { name: "Result view" });
      await expect(result).toContainText('{"name": "John",');
      await expect(result).toContainText('"age": 5}');
    });

    test("shows a place in a choice, which selects nothing", async ({ page }) => {
      await openRepair(page, INPUT, CHOICES);

      const dialog = page.getByRole("dialog");
      for (const index of [1, 0]) {
        await showFirst(page, index);
        await expect(dialog.getByRole("radio", { checked: true })).toHaveCount(0);
      }
      await expect(dialog.getByRole("group", { name: "Original input" })).toHaveCount(
        1,
      );
      await expect(
        dialog.getByRole("button", { name: "Apply selected fix" }),
      ).toHaveAttribute("aria-disabled", "true");

      // The arrow keys move between the choices. The one with the focus stays in view.
      const radios = dialog.getByRole("radio");
      await radios.first().focus();
      await page.keyboard.press("Space");
      await expect(radios.first()).toBeChecked();
      for (const next of [1, 0]) {
        await page.keyboard.press("ArrowDown");
        await expect(radios.nth(next)).toBeChecked();
        await expect(radios.nth(next)).toBeInViewport({ ratio: 1 });
      }

      // Also with the mouse: what was pressed stays under the pointer.
      const other = radios.nth(1);
      await other.scrollIntoViewIfNeeded();
      const before = await other.boundingBox();
      await other.click();
      await expect(other).toBeChecked();
      const after = await other.boundingBox();
      expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2);
    });
  });
}

test("uses the repaired result as input, and Undo brings the text back", async ({
  page,
}) => {
  await uploadAndRepair(page, '{\n  "name: "John,\n  "active": true\n}');
  await page.getByRole("button", { name: "Accept likely repair" }).click();

  const input = page.getByRole("region", { name: "Input JSON editor" });
  const content = input.locator(".cm-content");
  const tray = page.getByRole("region", { name: "Validation status" });
  await expect(tray).toContainText("Repaired. The fixed JSON is in Result.");
  await expect(page.getByText("Repaired in Result")).toBeVisible();
  await expect(content).toContainText('"name: "John,');

  await tray.getByRole("button", { name: "Use as input" }).click();
  await expect(content).toContainText('"name": "John",');
  await expect(tray).toContainText("JSON is valid");
  await expect(content).toBeFocused();

  await page.keyboard.press("Control+z");
  await expect(content).toContainText('"name: "John,');
  await expect(tray).toContainText("2 errors");
});

test("Ctrl+Enter runs the main action, and Repair turns plain once used", async ({
  page,
}) => {
  await page.goto("/");
  const content = page.locator(".cm-content").first();
  const tray = page.getByRole("region", { name: "Validation status" });
  await expect(tray).toContainText("JSON is valid");

  // Valid JSON: the shortcut beautifies, and the editor gets no new line.
  const before = await content.innerText();
  await content.click();
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".cm-content")).toHaveCount(2);
  expect(await content.innerText()).toBe(before);

  await uploadAndRepair(page, '{\n  "name: "John,\n  "active": true\n}');
  await page.getByRole("button", { name: "Accept likely repair" }).click();
  await expect(tray).toContainText("Repaired.");
  await page.mouse.move(0, 0);
  await expect(
    page.getByRole("button", { exact: true, name: "Repair JSON" }),
  ).toHaveCSS("background-color", "rgb(255, 255, 255)");
});
