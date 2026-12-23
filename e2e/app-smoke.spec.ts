import { expect, test, type Page } from "@playwright/test";

test("loads the Epic 03 validation workspace", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("Input JSON")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Actions" })).toBeVisible();
  await expect(page.getByText("No result yet")).toBeVisible();
  await expect(page.getByRole("region", { name: /input json editor/i })).toBeVisible();
});

test("shows automatic validation diagnostics for broken JSON", async ({ page }) => {
  await page.goto("/");

  await page.locator(".cm-content").click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
  await page.keyboard.type('{"a":1 "b":2}');

  await expect(page.getByText(/missing comma/i)).toBeVisible();
});

/** Longer than the 1.5 s save delay. */
const SAVE_WAIT_MS = 2_000;

const button = (page: Page, name: string) => page.locator("button", { hasText: name });
const inputEditor = (page: Page) => page.locator(".cm-content").first();
const resultEditor = (page: Page) => page.locator(".cm-content").nth(1);

test("enables the format actions on a first visit and after a reload", async ({
  page,
}) => {
  await page.goto("/");
  for (const name of ["Beautify", "Minify", "Convert"]) {
    await expect(button(page, name)).toBeEnabled();
  }
  await page.waitForTimeout(SAVE_WAIT_MS);

  await page.reload();
  await button(page, "Minify").click();

  await expect(resultEditor(page)).toContainText('{"name":"John"');
});

for (const format of ["YAML", "XML", "CSV"]) {
  test(`restores a ${format} result after a reload`, async ({ page }) => {
    await page.goto("/");
    await button(page, "Convert").click();
    await button(page, `Convert to ${format}`).click();
    await expect(resultEditor(page)).toContainText("John");
    const shown = await resultEditor(page).innerText();
    await page.waitForTimeout(SAVE_WAIT_MS);

    await page.reload();

    await expect(resultEditor(page)).toContainText("John");
    expect(await resultEditor(page).innerText()).toBe(shown);
  });
}

test("restores schema text without a verdict", async ({ page }) => {
  await page.goto("/");
  await expect(button(page, "Beautify")).toBeEnabled();
  const schema = page.locator("textarea");
  await page.getByRole("button", { name: "Schema", exact: true }).click();
  await schema.fill('{"type":"object"}');
  await button(page, "Check Schema").click();
  await expect(page.getByText("JSON is valid against the schema.")).toBeVisible();
  await page.waitForTimeout(SAVE_WAIT_MS);

  await page.reload();
  await page.getByRole("button", { name: "Schema", exact: true }).click();

  await expect(schema).toHaveValue('{"type":"object"}');
  await expect(page.getByText("Not checked yet.")).toBeVisible();
  await expect(page.getByText("JSON is valid against the schema.")).toBeHidden();
});

test("restores an invalid edited result as text", async ({ page }) => {
  await page.goto("/");
  await button(page, "Beautify").click();
  await resultEditor(page).locator(".cm-line").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type("]");
  await expect(page.getByRole("alert")).toContainText("invalid JSON");
  const shown = await resultEditor(page).innerText();
  await page.waitForTimeout(SAVE_WAIT_MS);

  await page.reload();

  await expect(page.getByRole("alert")).toContainText("invalid JSON");
  expect(await resultEditor(page).innerText()).toBe(shown);
  await page.getByRole("button", { name: "tree view" }).click();
  await expect(page.getByText("Fix the JSON in Code view first.")).toBeVisible();
});

test("rejects a paste that passes 10 MB and keeps document and result", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Minify").click();
  const result = await resultEditor(page).innerText();
  const before = await inputEditor(page).innerText();

  await inputEditor(page).click();
  await page.keyboard.insertText("é".repeat(5 * 1024 * 1024));

  await expect(page.getByText(/larger than 10 MB/)).toBeVisible();
  expect(await inputEditor(page).innerText()).toBe(before);
  expect(await resultEditor(page).innerText()).toBe(result);
});

test("shows the message of a rejected upload and keeps the input", async ({ page }) => {
  await page.goto("/");
  await expect(button(page, "Beautify")).toBeEnabled();
  const before = await inputEditor(page).innerText();

  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("a"),
    });

  await expect(page.getByRole("alert")).toContainText("Only .json files");
  expect(await inputEditor(page).innerText()).toBe(before);
});

test("starts the worker again after a crash", async ({ page }) => {
  await page.goto("/");
  await expect(button(page, "Minify")).toBeEnabled();
  const [worker] = page.workers();
  if (!worker) throw new Error("worker missing");
  await worker.evaluate(() => {
    setTimeout(() => {
      throw new Error("forced crash");
    });
  });
  await expect.poll(() => page.workers()).not.toContain(worker);

  await button(page, "Minify").click();

  await expect(resultEditor(page)).toContainText('{"name":"John"');
});
