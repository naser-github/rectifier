import { expect, test, type Page } from "@playwright/test";

const resultEditor = (page: Page) => page.locator(".cm-content").nth(1);

async function convert(page: Page, json: string, format: "XML" | "CSV") {
  await page.goto("/");
  await expect(page.locator("button", { hasText: "Convert" })).toBeEnabled();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "input.json",
      mimeType: "application/json",
      buffer: Buffer.from(json),
    });
  await expect(page.locator(".cm-content").first()).toContainText("marker");
  await expect(page.getByText("JSON is valid")).toBeVisible();
  await page.locator("button", { hasText: "Convert" }).click();
  await page.locator("button", { hasText: `Convert to ${format}` }).click();
}

test("writes XML that the browser parses without an error", async ({ page }) => {
  await convert(
    page,
    JSON.stringify({ marker: 1, "a:b": "x & <y>", "tab\tkey": [[], {}] }),
    "XML",
  );
  await expect(resultEditor(page)).toContainText("</root>");
  const xml = await resultEditor(page).innerText();

  const parsed = await page.evaluate((text) => {
    const document = new DOMParser().parseFromString(text, "application/xml");
    return {
      errors: document.getElementsByTagName("parsererror").length,
      root: document.documentElement.tagName,
      children: Array.from(document.documentElement.children, (child) => [
        child.tagName,
        child.getAttribute("name"),
        child.children.length,
      ]),
    };
  }, xml);

  expect(parsed).toEqual({
    errors: 0,
    root: "root",
    children: [
      ["marker", null, 0],
      ["item", "a:b", 0],
      ["item", "tab\tkey", 2],
    ],
  });
});

test("explains a character that XML cannot hold", async ({ page }) => {
  await convert(page, '{"marker":"\\u0000"}', "XML");

  await expect(page.getByRole("alert")).toContainText("U+0000");
});
