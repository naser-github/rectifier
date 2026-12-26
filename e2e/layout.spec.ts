import { expect, test, type Page } from "@playwright/test";

const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];
const DESKTOPS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
];
const ACTIONS = ["Beautify", "Minify", "Convert", "Repair JSON"];
const THREE_ERRORS = '{\n  "a": 1\n  "b": 2\n  "c": 3\n  "d": 4\n}';
const ONE_ERROR = '{"name":"Alice" "active":true}';

const tray = (page: Page) => page.getByRole("region", { name: "Validation status" });
const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const action = (page: Page, name: string) => page.locator("button", { hasText: name });

const open = async (page: Page): Promise<void> => {
  await page.goto("/");
  await expect(tray(page)).toContainText("JSON is valid");
};

const upload = async (page: Page, text: string): Promise<void> => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload JSON" }).click();
  await (
    await chooser
  ).setFiles({
    name: "input.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
};

const convert = async (page: Page, format: string): Promise<void> => {
  await action(page, "Convert").click();
  await page.getByRole("button", { name: `Convert to ${format}` }).click();
};

const expectNoSidewaysScroll = async (page: Page): Promise<void> => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
};

/**
 * Controls that are too low, or that something else covers, is clipped, or
 * sits outside the screen once it is scrolled into view.
 */
const unusableControls = (page: Page, minHeight: number): Promise<string[]> =>
  page.evaluate((lowest) => {
    const root = document.querySelector('[role="dialog"][aria-modal="true"]');
    const controls = (root ?? document).querySelectorAll<HTMLElement>(
      'button:not(:disabled), [role="button"], textarea',
    );
    const problems: string[] = [];
    for (const control of controls) {
      if (control.closest('[aria-hidden="true"], [inert]')) continue;
      if (control.getClientRects().length === 0) continue;
      control.scrollIntoView({ block: "center", inline: "nearest" });
      const rect = control.getBoundingClientRect();
      const name = control.getAttribute("aria-label") ?? control.textContent;
      if (rect.height < lowest) {
        problems.push(`${name}: ${String(rect.height)}px high`);
      }
      const points = [
        [rect.left + 3, rect.top + 3],
        [rect.right - 3, rect.bottom - 3],
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
      ] as const;
      const isHit = points.every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && control.contains(hit);
      });
      if (!isHit) problems.push(`${name}: covered or clipped`);
    }
    window.scrollTo(0, 0);
    return problems;
  }, minHeight);

test("loads the Prompt font and makes no outside request", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  await open(page);

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.family.includes("Prompt") && face.status === "loaded")
      .map((face) => face.weight);
  });

  expect(loaded).toContain("400");
  expect(loaded).toContain("800");
  expect(urls.some((url) => url.endsWith(".woff2"))).toBe(true);
  const origin = new URL(page.url()).origin;
  const outside = urls.filter(
    (url) => !url.startsWith("data:") && new URL(url).origin !== origin,
  );
  expect(outside).toEqual([]);
});

test("colours with an opacity produce CSS", async ({ page }) => {
  await open(page);

  await expect(tray(page)).toHaveCSS("background-color", "rgba(255, 255, 255, 0.75)");
  await expect(page.getByTestId("paper")).toHaveCSS(
    "background-color",
    "rgb(246, 244, 241)",
  );
});

for (const viewport of DESKTOPS) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test(`framed page without page scroll at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);

    const frame = page.getByTestId("app-frame");
    expect(await frame.boundingBox()).toEqual({
      x: 18,
      y: 18,
      width: viewport.width - 36,
      height: viewport.height - 36,
    });
    await expect(frame).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(frame).toHaveCSS("padding", "14px");
    await expect(frame).toHaveCSS("border-radius", "14px");

    for (const text of [null, THREE_ERRORS]) {
      if (text !== null) {
        await upload(page, text);
        await expect(tray(page)).toContainText("3 errors");
      }
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollHeight -
            document.documentElement.clientHeight,
        ),
      ).toBe(0);
      for (const name of ACTIONS) {
        await expect(action(page, name), name).toBeInViewport({ ratio: 1 });
      }
      expect(await unusableControls(page, 32)).toEqual([]);
    }
  });

  test(`Convert menu at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);

    await action(page, "Convert").click();

    for (const name of ACTIONS) {
      await expect(action(page, name).first(), name).toBeInViewport({ ratio: 1 });
    }
    for (const name of ["Convert to YAML", "Convert to CSV", "Cancel"]) {
      await expect(page.getByRole("button", { name }), name).toBeInViewport({
        ratio: 1,
      });
    }
    expect(await unusableControls(page, 32)).toEqual([]);
  });
}

const SHORT_DESKTOPS = [
  { width: 1366, height: 650 },
  { width: 1280, height: 560 },
  { width: 1024, height: 768 },
  { width: 1024, height: 600 },
];
const MANY_ERRORS = `[${Array.from({ length: 300 }, () => '{"a" 1}').join(",")}]`;

for (const viewport of SHORT_DESKTOPS) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test(`every action and the editor stay usable at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);

    for (const [text, summary] of [
      [null, "JSON is valid"],
      [THREE_ERRORS, "3 errors"],
      [MANY_ERRORS, "300 errors"],
    ] as const) {
      if (text !== null) await upload(page, text);
      await expect(tray(page)).toContainText(summary);
      // Reachable by scrolling the page, and not clipped inside the dock
      for (const name of ACTIONS) {
        const button = action(page, name);
        await button.evaluate((element) => {
          element.scrollIntoView({ block: "end" });
        });
        await expect(button, name).toBeInViewport({ ratio: 1 });
      }
      expect(await unusableControls(page, 32)).toEqual([]);
      const editor = await page.locator(".cm-editor").first().boundingBox();
      expect(editor?.height).toBeGreaterThanOrEqual(200);
    }

    // The page itself can be scrolled by the user to the end of the tray
    await page.mouse.move(5, 5);
    await page.mouse.wheel(0, 2000);
    await expect(tray(page)).toBeInViewport({ ratio: 1 });
  });
}

for (const viewport of SHORT_DESKTOPS) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test(`the open Convert menu hides no action at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);

    await action(page, "Convert").first().click();

    // Read before anything scrolls the panel.
    for (const name of ["Beautify", "Minify", "Convert"]) {
      await expect(action(page, name).first(), name).toBeInViewport({ ratio: 1 });
    }
    for (const name of ["YAML", "XML", "CSV"]) {
      const item = page.getByRole("button", { name: `Convert to ${name}` });
      await item.click({ trial: true });
    }
    await page.getByRole("button", { name: "Cancel" }).click({ trial: true });
  });
}

test("a tap shows why a control is disabled", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await open(page);

  // Playwright counts aria-disabled as not clickable
  await tab(page, "Result").tap({ force: true });

  await expect(page.getByRole("tooltip")).toHaveText("Create a result first.");
  await context.close();
});

test("the frame stops at 1500px and stays centred", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page);

  const frame = await page.getByTestId("app-frame").boundingBox();

  expect(frame?.width).toBe(1500);
  expect(frame?.x).toBe(210);
});

for (const viewport of PHONES) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test.describe(`phone ${size}`, () => {
    test.use({ viewport, permissions: ["clipboard-read", "clipboard-write"] });

    test("has one column and every control can be used", async ({ page }) => {
      await open(page);

      const frame = await page.getByTestId("app-frame").boundingBox();
      expect(frame?.x).toBe(0);
      expect(frame?.width).toBe(viewport.width);
      const editor = await page.locator(".cm-editor").first().boundingBox();
      expect(editor?.height).toBeGreaterThanOrEqual(190);
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);

      const beautify = await action(page, "Beautify").boundingBox();
      const minify = await action(page, "Minify").boundingBox();
      const repair = await action(page, "Repair JSON").boundingBox();
      expect(minify?.y).toBe(beautify?.y);
      expect(repair?.width).toBeGreaterThan((beautify?.width ?? 0) * 1.9);

      await action(page, "Convert").click();
      await expect(page.getByRole("button", { name: "Cancel" })).toBeInViewport({
        ratio: 1,
      });
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);

      await upload(page, THREE_ERRORS);
      await expect(tray(page)).toContainText("3 errors");
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);

      await tray(page).getByRole("button", { name: "Go to error" }).click();
      await expect(page.locator(".cm-error-mark").first()).toBeInViewport();

      await page.getByRole("button", { name: "Schema", exact: true }).click();
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);
    });

    test("a conversion opens Result and nothing covers it", async ({ page }) => {
      await open(page);

      await convert(page, "YAML");

      await expect(tab(page, "Result")).toHaveAttribute("aria-selected", "true");
      await expect(tab(page, "Result")).toBeFocused();
      await expect(tab(page, "Result")).toBeInViewport({ ratio: 1 });
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);

      // The reason of a disabled view does not lie over the tabs
      await page.getByRole("button", { name: "tree view" }).focus();
      const reason = page.getByRole("tooltip");
      await expect(reason).toBeAttached();
      const tip = await page
        .locator("[data-radix-popper-content-wrapper]")
        .boundingBox();
      const row = await tab(page, "Result").boundingBox();
      expect(tip?.y).toBeGreaterThanOrEqual((row?.y ?? 0) + (row?.height ?? 0));
      await page.keyboard.press("Escape");

      // The toast takes its own place instead of floating
      await page.getByRole("button", { name: "Copy result" }).click();
      const toast = page.getByText("Result copied");
      await expect(toast).toBeVisible();
      await expect(toast.locator("..")).toHaveCSS("position", "static");
      await expectNoSidewaysScroll(page);
    });

    test("an accepted repair opens Result", async ({ page }) => {
      await open(page);
      await upload(page, ONE_ERROR);
      await expect(action(page, "Repair JSON")).toBeEnabled();

      await action(page, "Repair JSON").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expectNoSidewaysScroll(page);
      expect(await unusableControls(page, 40)).toEqual([]);
      await page.getByRole("button", { name: "Accept repair" }).click();

      await expect(tab(page, "Result")).toBeFocused();
      await expect(tab(page, "Result")).toBeInViewport({ ratio: 1 });
      await expect(tab(page, "Result")).toHaveAttribute("aria-selected", "true");
    });

    test("a failed action shows its error beside the actions", async ({ page }) => {
      await open(page);
      await upload(page, "[1,2]");
      await expect(tray(page)).toContainText("JSON is valid");

      await convert(page, "CSV");

      await expect(page.getByRole("alert")).toContainText("CSV requires");
      await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
      await expect(tab(page, "Input")).toHaveAttribute("aria-selected", "true");
    });
  });
}
