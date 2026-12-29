import { expect, test } from "@playwright/test";

const LIKELY = "Review likely repair";
const SAFE = "Review safe repair";
const CHOICE = "Choose a repair";

test.describe("Which dialog Repair JSON opens", () => {
  for (const [input, title, button] of [
    ['{"a":1 "b":2,}', SAFE, "Accept repair"],
    ["```json\n{a:.5}\n```", SAFE, "Accept repair"],
    ['{"a":True}', LIKELY, "Accept likely repair"],
    ['{"name: "John"}', LIKELY, "Accept likely repair"],
    ['{"a":1}\n{"a":2}', LIKELY, "Accept likely repair"],
    // A safe fix beside an assumption is a likely repair.
    ['{"a":1 "b":None}', LIKELY, "Accept likely repair"],
    ['"name" "John"', CHOICE, "Apply selected fix"],
    ["[[1,2]", CHOICE, "Apply selected fix"],
  ] as const) {
    test(`${JSON.stringify(input)}: ${title}`, async ({ page }) => {
      await page.goto("/");
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles({
          buffer: Buffer.from(input),
          mimeType: "application/json",
          name: "input.json",
        });
      const repair = page.locator("button", { hasText: "Repair JSON" });
      await expect(repair).not.toHaveAttribute("aria-disabled", "true");
      await expect(repair).toBeEnabled();
      await repair.click();

      await expect(page.getByRole("dialog")).toHaveCount(1);
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: button, exact: true }),
      ).toBeVisible();
      await expect(dialog.getByText("Rectifier had to assume something.")).toHaveCount(
        title === LIKELY ? 1 : 0,
      );
    });
  }
});
