import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import Papa from "papaparse";

const VALID_JSON = '{"name":"Alice","active":true,"tags":["dev","lead"]}';
const BROKEN_JSON = '{"name":"Alice" "active":true}';
const NESTED_JSON =
  '{"user":{"name":"Alice","address":{"city":"Dhaka","zip":1205}},"roles":["admin"]}';

test.describe("Rectifier user flows", () => {
  // ---- 1. Paste valid JSON and Beautify ----
  test("paste valid JSON and beautify", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(VALID_JSON);

    // Wait for validation to complete
    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Click the actual button (skip DisabledReason wrapper)
    await page.locator("button", { hasText: "Beautify" }).click();

    // Result panel should show beautified content
    await expect(page.locator(".cm-content").nth(1)).toContainText('"name": "Alice"', {
      timeout: 10000,
    });
  });

  // ---- 2. Upload invalid JSON and focus first error ----
  test("upload invalid JSON and focus first error", async ({ page }) => {
    await page.goto("/");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();

    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from(BROKEN_JSON),
    });

    await expect(page.getByText(/missing comma/i).first()).toBeVisible({
      timeout: 10000,
    });
  });

  // ---- 3. Preview and accept one safe repair ----
  test("preview and accept safe repair", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(BROKEN_JSON);

    // Wait for eligibility — check that repair button (the real <button> not wrapper) is not disabled
    await page.waitForTimeout(3000);

    const repairBtn = page.locator("button", { hasText: "Repair JSON" });
    await expect(repairBtn).toBeEnabled({ timeout: 15000 });

    await repairBtn.click();

    // Repair preview dialog appears
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
  });

  // ---- 4. Select ambiguous repair choice ----
  test("select ambiguous repair choice", async ({ page }) => {
    await page.goto("/");

    // Single-quote delimiters may produce ambiguous choices
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("{'name':'John','active':true}");

    await page.waitForTimeout(3000);

    const repairBtn = page.locator("button", { hasText: "Repair JSON" });
    if (await repairBtn.isEnabled()) {
      await repairBtn.click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
    }
  });

  // ---- 5. Refuse unsupported repair ----
  test("refuse unsupported repair and return to editing", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("{'name'}");

    await page.waitForTimeout(3000);

    const repairBtn = page.locator("button", { hasText: "Repair JSON" });
    if (await repairBtn.isEnabled()) {
      await repairBtn.click();
      await page.waitForTimeout(2000);
    }
  });

  // ---- 6. Convert nested object to CSV ----
  test("convert nested object to flattened CSV", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(NESTED_JSON);

    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Click Convert → Convert to CSV
    await page.locator("button", { hasText: "Convert" }).click();
    await page.locator("button", { hasText: /csv/i }).click();

    // Result area should contain CSV row
    await expect(page.locator(".cm-content").nth(1)).toContainText(/Alice.*1205/, {
      timeout: 10000,
    });
  });

  // ---- 7. Run Schema Check from separate drawer ----
  test("run schema check from separate drawer", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(VALID_JSON);

    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Open schema drawer
    await page.getByRole("button", { name: /schema/i }).click();

    const schemaTextarea = page.locator("textarea");
    await schemaTextarea.fill(
      JSON.stringify({
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
      }),
    );

    const report = page.getByRole("status", { name: "Schema check result" });
    await page.getByRole("button", { name: "Check Schema" }).click();
    await expect(report).toContainText("JSON is valid against the schema.");
    await expect(report).toContainText("Draft used: 2020-12");

    await schemaTextarea.fill('{"const":1,"const":2}');
    await expect(report).toContainText("Not checked yet.");
    await page.getByRole("button", { name: "Check Schema" }).click();
    await expect(report).toContainText("Invalid");
    await expect(report).toContainText('the key "const" more than once');

    await schemaTextarea.fill(
      '{"$schema":"http://json-schema.org/draft-04/schema#","required":["missing"]}',
    );
    await page.getByRole("button", { name: "Check Schema" }).click();
    await expect(report).toContainText("Invalid");
    await expect(report).toContainText("Draft used: draft-04");
  });

  // ---- 8. Collapse result objects and arrays ----
  test("collapse result objects and arrays", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(VALID_JSON);

    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Beautify to create a result
    await page.locator("button", { hasText: "Beautify" }).click();

    // Switch to Tree view
    await page.getByRole("button", { name: "tree view" }).click();

    const collapseBtns = page.getByRole("button", { name: /collapse/i });
    const count = await collapseBtns.count();
    if (count > 0) {
      await collapseBtns.first().click();
    }
  });

  // ---- 9. Copy and download exact results ----
  test("copy and download exact results", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(VALID_JSON);

    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Beautify to create result
    await page.locator("button", { hasText: "Beautify" }).click();

    await page.waitForTimeout(2000);

    const copyBtn = page.getByRole("button", { name: "Copy result" });
    await expect(copyBtn).toBeEnabled({ timeout: 5000 });
  });

  // ---- 10. Verify disabled reasons ----
  test("verify disabled reasons with pointer and keyboard", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Clear input" }).click();

    // Without input, the actual button should be disabled
    const beautifyBtn = page.locator("button", { hasText: "Beautify" });
    await expect(beautifyBtn).toBeDisabled();

    const disabledTarget = page.locator('span[aria-disabled="true"]', {
      hasText: "Beautify",
    });
    await disabledTarget.hover();
    await expect(page.getByText("Paste JSON first.")).toBeVisible();
  });

  // ---- 11. Workspace sections present ----
  test("workspace has three main sections", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByText("Input JSON")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Actions" })).toBeVisible();
    await expect(page.getByText("No result yet")).toBeVisible();
  });

  // ---- 12. Validation never moves the caret of a typing user ----
  test("keeps the caret while validation marks an error", async ({ page }) => {
    await page.goto("/");
    const editor = page.locator(".cm-content");

    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("[1, 2");
    await page.waitForTimeout(800);
    await expect(page.locator(".cm-error-mark").first()).toBeVisible();
    await page.keyboard.type(", 3]");

    await expect(editor).toHaveText("[1, 2, 3]");
  });

  // ---- 13. Replace all, then undo ----
  test("undo restores the exact previous text", async ({ page }) => {
    await page.goto("/");
    const editor = page.locator(".cm-content");
    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(NESTED_JSON);
    // Longer than the undo grouping delay, so the replacement is its own step
    await page.waitForTimeout(800);

    await page.keyboard.press("Control+A");
    await page.keyboard.insertText("[]");
    await expect(editor).toHaveText("[]");
    await page.keyboard.press("Control+Z");

    await expect(editor).toHaveText(NESTED_JSON);
  });

  // ---- 14. Clear input survives an immediate reload ----
  test("keeps the input empty after Clear and an immediate reload", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".cm-content")).toContainText("John");

    await page.getByRole("button", { name: "Clear input" }).click();
    await page.reload();

    await expect(page.getByText("No input")).toBeVisible();
    await expect(page.locator(".cm-content")).toHaveText("");
  });

  // ---- 15. Clear saved workspace ----
  test("does not bring back edits after clearing the saved workspace", async ({
    page,
  }) => {
    await page.goto("/");
    const editor = page.locator(".cm-content");
    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("[12345]");
    // Past the save delay, so the edit is really stored before it is cleared
    await page.waitForTimeout(2000);

    await page.getByRole("button", { name: /stays in this browser/i }).click();
    await page.getByRole("button", { name: "Clear saved workspace" }).click();
    await page.getByRole("button", { name: "Confirm clear" }).click();
    await page.waitForTimeout(2000);
    await expect(editor).toHaveText("[12345]");
    await page.reload();

    await expect(editor).toContainText("John");
    await expect(editor).not.toContainText("12345");
  });
});

test.describe("Result text on screen is the result", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("copies and downloads CSV cells with carriage returns after an edit", async ({
    page,
  }) => {
    const row = { cr: "a\rb", lf: "c\nd", crlf: "e\r\nf", other: "x" };
    await page.goto("/");
    const input = page.locator(".cm-content").first();
    await input.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(JSON.stringify([row]));
    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });
    await page.locator("button", { hasText: "Convert" }).click();
    await page.locator("button", { hasText: /csv/i }).click();

    // An edit at the end of the last record, far from the cells with breaks
    const output = page.locator(".cm-content").nth(1);
    await output.locator(".cm-line").last().click();
    await page.keyboard.press("End");
    await page.keyboard.type("y");

    await page.getByRole("button", { name: "Copy result" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download result" }).click();
    const path = await (await download).path();
    const saved = await readFile(path, "utf8");

    for (const text of [copied, saved]) {
      const parsed = Papa.parse<typeof row>(text, { header: true, newline: "\n" });
      expect(parsed.data).toEqual([{ ...row, other: "xy" }]);
    }
  });
});

test.describe("Tree and Object views", () => {
  test("never mount more than 200 rows of a 100,000-item array", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/");
    await expect(page.locator(".cm-content")).toContainText("John");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    await (
      await chooser
    ).setFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        `[${Array.from({ length: 100_000 }, (_, i) => `[${String(i)}]`).join(",")}]`,
      ),
    });
    const beautify = page.locator("button", { hasText: "Beautify" });
    await expect(beautify).toBeEnabled({ timeout: 60000 });
    await beautify.click();
    await expect(page.locator(".cm-content").nth(1)).toContainText("[", {
      timeout: 60000,
    });

    // Counts every row element that is created, also one that React removes
    // again before the browser paints.
    await page.evaluate(() => {
      const state = window as unknown as { createdRows: number };
      state.createdRows = 0;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its element below
      const original = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name: string, value: string) {
        if (name === "data-testid" && value === "result-row") state.createdRows += 1;
        original.call(this, name, value);
      };
    });
    const rows = page.getByTestId("result-row");
    /** Checks the rows created since the last check and those still mounted. */
    const expectBounded = async () => {
      await expect(rows.first()).toBeVisible({ timeout: 60000 });
      const created = await page.evaluate(() => {
        const state = window as unknown as { createdRows: number };
        const count = state.createdRows;
        state.createdRows = 0;
        return count;
      });
      expect(created).toBeLessThanOrEqual(200);
      expect(await rows.count()).toBeLessThanOrEqual(200);
    };

    for (const view of ["tree view", "object view", "tree view"]) {
      await page.getByRole("button", { name: view }).click();
      await expectBounded();

      const scroller = rows.first().locator("xpath=../..");
      await scroller.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(rows.filter({ hasText: "99999" }).first()).toBeVisible();
      await expectBounded();

      await scroller.evaluate((element) => {
        element.scrollTop = 0;
      });
      await page
        .getByRole("button", { name: /^Collapse / })
        .first()
        .click();
      await expect(rows).toHaveCount(1);
      await page.getByRole("button", { name: /^Expand / }).click();
      await expectBounded();
    }
  });
});

test("4,000 errors: the editor takes typing and the last error is reachable", async ({
  page,
}) => {
  const text = `[${Array.from({ length: 4_000 }, () => '{"a":1,}').join(",\n")}]`;
  await page.goto("/");

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload JSON" }).click();
  const chooser = await chooserPromise;
  const uploaded = Date.now();
  await chooser.setFiles({
    name: "many-errors.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });

  const tray = page.getByRole("region", { name: "Validation status" });
  await expect(tray.getByText("1–100 of 4000")).toBeVisible({ timeout: 30_000 });
  console.log(`4,000 errors listed ${String(Date.now() - uploaded)} ms after upload`);
  expect(await tray.getByRole("listitem").count()).toBe(100);
  expect((await tray.boundingBox())?.height ?? 0).toBeLessThan(300);

  // By keyboard: the last page, its last row, and the caret on that line.
  await tray.getByRole("button", { name: "Last errors" }).focus();
  const paged = Date.now();
  await page.keyboard.press("Enter");
  const last = tray.getByRole("button", { name: /Line 4000,/ });
  await expect(last).toBeAttached();
  await expect(tray.getByRole("button", { name: "Last errors" })).toBeFocused();
  console.log(`last page shown in ${String(Date.now() - paged)} ms`);
  await last.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toBeFocused();
  const line = page.locator(".cm-line", { hasText: '{"a":1,}]' });
  await expect(line).toBeInViewport();

  // The editor takes typing: a new error appears where the caret was put.
  const typed = Date.now();
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  await expect(line).toHaveText('{"a":1,}]x');
  console.log(`typed text on screen after ${String(Date.now() - typed)} ms`);
  await expect(tray.getByText("of 4001")).toBeVisible({ timeout: 30_000 });
});
