import { expect, test, type Page } from "@playwright/test";

test.describe("Adversarial safety and stability", () => {
  test("handles deep nesting without crash", async ({ page }) => {
    test.setTimeout(60000);
    await page.goto("/");

    // Use evaluate to inject text directly via CodeMirror's API
    const deepText = await page.evaluate(() => {
      let obj: unknown = "leaf";
      for (let i = 0; i < 50; i++) obj = { n: obj };
      return JSON.stringify(obj);
    });

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");

    // Paste via evaluate for speed
    await page.keyboard.insertText(deepText);

    await page.waitForTimeout(4000);

    // Page should survive — verify by checking header is still visible
    await expect(page.getByText("Rectifier")).toBeVisible();
  });

  test("handles large arrays without crash", async ({ page }) => {
    test.setTimeout(60000);
    await page.goto("/");

    const arrText = JSON.stringify(Array.from({ length: 1000 }, (_, i) => i));
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(arrText);

    await page.waitForTimeout(4000);

    // Page should survive
    await expect(page.getByText("Rectifier")).toBeVisible();
  });

  test("handles heavily broken JSON", async ({ page }) => {
    await page.goto("/");

    const broken =
      '{"a":1 "b":2 "c": {"d":3 "e":4 {"f" {"g":1 "h":2 ] "i":} "j":[1 2 3 ';

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(broken);

    await expect(page.getByText(/error|missing|expect/i).first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("handles unknown escape sequence without crash", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type('{"bad": "\\z hello"}');

    await page.waitForTimeout(3000);
    // Should not crash — verify page is still responsive
    await page
      .getByText(/valid|error/i)
      .isVisible()
      .catch(() => undefined);
    await expect(page.getByText("Rectifier")).toBeVisible();
    await expect(page.getByText("Rectifier")).toBeVisible();
  });

  test("handles unterminated strings", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type('{"name": "unterminated');

    await expect(page.getByText(/error|unterminated|missing/i).first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("confirms no unsafe repair is silently applied", async ({ page }) => {
    await page.goto("/");

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type('{"a":1 "b":2}');

    await page.waitForTimeout(3000);

    const repairBtn = page.locator("button", { hasText: "Repair JSON" });
    if (await repairBtn.isEnabled()) {
      await repairBtn.click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
    }
  });
});

test.describe("Repair dialogs", () => {
  const SAFE = '{"a":1 "b":2}';
  const AMBIGUOUS = "[[1,2]";

  const inputText = (page: Page) =>
    page.getByRole("region", { name: "Input JSON editor" }).locator(".cm-content");
  const resultView = (page: Page) => page.getByRole("region", { name: "Result view" });
  const repairButton = (page: Page) =>
    page.locator("button", { hasText: "Repair JSON" });

  async function openRepair(page: Page, text: string) {
    await page.goto("/");
    await inputText(page).fill(text);
    await expect(repairButton(page)).toBeEnabled({ timeout: 15_000 });
    await repairButton(page).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole("heading", { level: 2 })).toBeFocused();
    return dialog;
  }

  /** Every Tab stop, in both directions, is inside the dialog. */
  async function expectFocusTrapped(page: Page) {
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let press = 0; press < 14; press += 1) {
        await page.keyboard.press(key);
        expect(
          await page.evaluate(
            () => document.activeElement?.closest('[role="dialog"]') !== null,
          ),
        ).toBe(true);
      }
    }
  }

  test("keeps focus inside and behind the dialog nothing works", async ({ page }) => {
    const dialog = await openRepair(page, SAFE);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await expectFocusTrapped(page);
    expect(await page.evaluate(() => document.getElementById("root")?.inert)).toBe(
      true,
    );
  });

  for (const close of ["Reject", "Close", "Escape", "backdrop"]) {
    test(`${close} returns to Repair JSON and changes nothing`, async ({ page }) => {
      const dialog = await openRepair(page, SAFE);
      if (close === "Escape") await page.keyboard.press("Escape");
      else if (close === "backdrop") await page.mouse.click(5, 5);
      else await dialog.getByRole("button", { name: close, exact: true }).click();

      await expect(dialog).toBeHidden();
      await expect(repairButton(page)).toBeFocused();
      await expect(inputText(page)).toHaveText(SAFE);
      await expect(page.getByText("No result yet")).toBeVisible();
    });
  }

  test("accept gives the exact result and focuses it", async ({ page }) => {
    const dialog = await openRepair(page, SAFE);
    await dialog.getByRole("button", { name: "Accept repair" }).click();

    await expect(dialog).toBeHidden();
    await expect(resultView(page)).toBeFocused();
    await expect(resultView(page).locator(".cm-content")).toHaveText('{"a":1, "b":2}');
    await expect(inputText(page)).toHaveText(SAFE);
  });

  test("accept on a phone goes to the Result tab", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = await openRepair(page, SAFE);
    await dialog.getByRole("button", { name: "Accept repair" }).click();

    await expect(page.getByRole("tab", { name: "Result" })).toBeFocused();
    await expect(resultView(page).locator(".cm-content")).toHaveText('{"a":1, "b":2}');
  });

  test("choosing applies exactly the chosen repair", async ({ page }) => {
    const dialog = await openRepair(page, AMBIGUOUS);
    await expectFocusTrapped(page);
    const apply = dialog.getByText("Apply selected fix");
    await expect(dialog.locator('input[type="radio"]:checked')).toHaveCount(0);
    await apply.hover({ force: true });
    await expect(page.getByRole("tooltip")).toHaveText("Select one choice first");

    await dialog.getByRole("radio", { description: /\[\[1\],2\]/ }).check();
    await expect(dialog.getByRole("group", { name: "Proposed result" })).toContainText(
      "2]",
    );
    await apply.click();

    await expect(resultView(page)).toBeFocused();
    await expect(resultView(page).locator(".cm-content")).toHaveText("[[1],2]");
    await expect(inputText(page)).toHaveText(AMBIGUOUS);
  });

  test("Edit manually puts the caret at the change", async ({ page }) => {
    const dialog = await openRepair(page, AMBIGUOUS);
    await dialog.getByRole("radio", { description: /\[\[1\],2\]/ }).check();
    await dialog.getByRole("button", { name: "Edit manually" }).click();

    await expect(inputText(page)).toBeFocused();
    await expect(inputText(page)).toHaveText(AMBIGUOUS);
    await expect(page.getByText("No result yet")).toBeVisible();
    await page.keyboard.type("|");
    await expect(inputText(page)).toHaveText("[[1|,2]");
  });
});
