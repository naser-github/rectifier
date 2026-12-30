import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { BrowserContext } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generateSmallObjectArray } from "../tests/fixtures/createLargeJson";
import { MEMORY_INPUTS } from "../tests/fixtures/memoryInputs";
import { PLAIN_WORD_SPEED_INPUTS } from "../tests/fixtures/ruleInputs";

test.describe("Large file and responsiveness", () => {
  // Generate deterministic large JSON in Node before the test
  function generateJson(sizeBytes: number): string {
    const items: string[] = [];
    let i = 0;
    let total = 0;
    while (total < sizeBytes - 128) {
      const entry = JSON.stringify({ k: i, v: "x".repeat(30) });
      if (total + entry.length + 2 >= sizeBytes - 2) {
        break;
      }
      items.push(entry);
      total += entry.length + 1;
      i++;
    }
    return "[" + items.join(",") + "]";
  }

  function generateObjectJson(sizeBytes: number): string {
    const entries: string[] = [];
    let i = 0;
    let total = 2;

    while (total < sizeBytes - 128) {
      const entry =
        JSON.stringify(`key_${String(i)}`) + ":" + JSON.stringify("x".repeat(30));
      if (total + entry.length + 1 >= sizeBytes - 2) {
        break;
      }
      entries.push(entry);
      total += entry.length + 1;
      i++;
    }

    return "{" + entries.join(",") + "}";
  }

  function removeFirstPropertyComma(text: string): string {
    const commaOffset = text.indexOf(',"key_');

    if (commaOffset === -1) {
      throw new Error("large repair fixture did not contain a removable comma");
    }

    return text.slice(0, commaOffset) + text.slice(commaOffset + 1);
  }

  async function uploadJson(page: Page, text: string) {
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer: Buffer.from(text, "utf-8"),
    });
  }

  /**
   * The sample already reads "valid", so wait until the editor holds the upload;
   * only then does the status speak about it.
   */
  async function expectUploadedValid(page: Page, start: string, timeout: number) {
    await expect(page.locator(".cm-content").first()).toContainText(start, {
      timeout,
    });
    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout });
  }

  async function startLongTaskMonitor(page: Page) {
    await page.evaluate(() => {
      const globalWindow = window as typeof window & {
        __rectifierLongTasks?: number[];
        __rectifierLongTaskObserver?: PerformanceObserver;
      };

      globalWindow.__rectifierLongTasks = [];
      globalWindow.__rectifierLongTaskObserver?.disconnect();

      if (!("PerformanceObserver" in window)) {
        return;
      }

      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            globalWindow.__rectifierLongTasks?.push(entry.duration);
          }
        });
        observer.observe({ entryTypes: ["longtask"] });
        globalWindow.__rectifierLongTaskObserver = observer;
      } catch {
        Reflect.deleteProperty(globalWindow, "__rectifierLongTaskObserver");
      }
    });
  }

  async function stopLongTaskMonitor(page: Page): Promise<number> {
    return page.evaluate(() => {
      const globalWindow = window as typeof window & {
        __rectifierLongTasks?: number[];
        __rectifierLongTaskObserver?: PerformanceObserver;
      };
      globalWindow.__rectifierLongTaskObserver?.disconnect();
      const durations = globalWindow.__rectifierLongTasks ?? [];
      return durations.length === 0 ? 0 : Math.max(...durations);
    });
  }

  async function getJsHeapUsedSize(
    context: BrowserContext,
    page: Page,
  ): Promise<number> {
    const session = await context.newCDPSession(page);
    await session.send("Performance.enable");
    const { metrics } = await session.send("Performance.getMetrics");
    await session.detach();

    const heapMetric = metrics.find((metric) => metric.name === "JSHeapUsedSize");
    return heapMetric?.value ?? 0;
  }

  for (const [name, eol] of [
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["CR", "\r"],
  ] as const) {
    test(`edits a 30 KB ${name} file and goes to the error on line 1501`, async ({
      page,
    }) => {
      await page.goto("/");
      const lines = ["[", ...Array.from({ length: 2998 }, () => "1234567,"), "1", "]"];
      lines[1500] = '{"a":1 "b":2},';
      const text = lines.join(eol);
      expect(text.length).toBeGreaterThan(25_000);
      await uploadJson(page, text);

      await page.getByRole("button", { name: /line 1501, col 8/i }).click();
      const editor = page.locator(".cm-content").first();
      await expect(editor.locator(".cm-error-focus")).toBeInViewport();
      // Typing the comma where the caret is makes the document valid
      await page.keyboard.type(",");
      await expect(editor).toContainText('{"a":1 ,"b":2},');
      await expect(page.getByText("JSON is valid")).toBeVisible();
    });
  }

  /** Records, for each key press, the time until the frame after it is done. */
  async function startKeyTimer(page: Page) {
    await page.evaluate(() => {
      const globalWindow = window as typeof window & { __keyTimes?: number[] };
      globalWindow.__keyTimes = [];
      window.addEventListener(
        "keydown",
        (event) => {
          requestAnimationFrame(() => {
            setTimeout(() => {
              globalWindow.__keyTimes?.push(performance.now() - event.timeStamp);
            });
          });
        },
        true,
      );
    });
  }

  async function takeKeyTimes(page: Page, count: number): Promise<number[]> {
    await page.waitForFunction(
      (expected) =>
        ((window as typeof window & { __keyTimes?: number[] }).__keyTimes?.length ??
          0) >= expected,
      count,
    );
    return page.evaluate(
      () =>
        (window as typeof window & { __keyTimes?: number[] }).__keyTimes?.splice(0) ??
        [],
    );
  }

  const prettyJson = (): string => {
    const items = Array.from({ length: 155_000 }, (_, i) => ({
      k: i,
      v: "x".repeat(30),
    }));
    return JSON.stringify(items, null, 2);
  };

  for (const [name, build] of [
    ["one-line", () => generateJson(10 * 1024 * 1024 - 1024)],
    ["pretty-printed", prettyJson],
  ] as const) {
    test(`keeps typing within budget in a ${name} 10 MB file`, async ({ page }) => {
      test.setTimeout(180000);
      await page.goto("/");
      const text = build();
      const bytes = Buffer.byteLength(text, "utf-8");
      expect(bytes).toBeGreaterThan(9 * 1024 * 1024);
      expect(bytes).toBeLessThanOrEqual(10 * 1024 * 1024 - 64);
      const path = test.info().outputPath("large.json");
      await writeFile(path, text);
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Upload JSON" }).click();
      await (await chooser).setFiles(path);
      await expectUploadedValid(page, "[", 60000);
      const editor = page.locator(".cm-content").first();
      await expect(editor).toContainText('"k"', { timeout: 60000 });
      await startKeyTimer(page);
      await startLongTaskMonitor(page);

      // Near the start: a new first item
      await editor.click();
      await page.keyboard.press("Control+Home");
      await page.keyboard.press("ArrowRight");
      await takeKeyTimes(page, 2);
      await page.keyboard.type("98765,", { delay: 50 });
      const startTimes = await takeKeyTimes(page, 6);
      await expect(editor).toContainText("[98765,");

      // Near the end: a new last item
      await page.keyboard.press("Control+End");
      await page.keyboard.press("ArrowLeft");
      await takeKeyTimes(page, 2);
      await expect(editor).not.toContainText(",12345");
      await page.keyboard.type(",12345", { delay: 50 });
      const endTimes = await takeKeyTimes(page, 6);
      await expect(editor).toContainText(/,12345\s*\]$/u);
      // Slower typing, so that validation answers arrive between the keys
      await page.keyboard.type(",678", { delay: 700 });
      const slowTimes = await takeKeyTimes(page, 4);
      await expect(editor).toContainText(/,12345,678\s*\]$/u);
      // The workspace holds the change: a broken end is reported on the last lines
      await page.keyboard.type("x");
      await expect(page.getByText("1 validation error")).toBeVisible({
        timeout: 60000,
      });
      const maxLongTask = await stopLongTaskMonitor(page);

      const worst = (times: number[]) => Math.round(Math.max(...times));
      console.log(
        `10 MB ${name} typing, worst key to frame: start ${String(worst(startTimes))} ms, ` +
          `end ${String(worst(endTimes))} ms, between validations ${String(worst(slowTimes))} ms, ` +
          `longest task ${String(Math.round(maxLongTask))} ms`,
      );
      for (const time of [...startTimes, ...endTimes, ...slowTimes]) {
        expect(time).toBeLessThanOrEqual(250);
      }
    });
  }

  for (const [name, action, build, shown] of [
    ["one-line", "Minify", () => generateJson(10 * 1024 * 1024 - 1024), '[{"k":0,'],
    [
      "pretty-printed",
      "Beautify",
      () => generateSmallObjectArray(10 * 1024 * 1024).text,
      '"id": 0,',
    ],
  ] as const) {
    test(`shows a large ${name} ${action} result without freezing`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      await page.goto("/");
      const path = test.info().outputPath("large.json");
      await writeFile(path, build());
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Upload JSON" }).click();
      await (await chooser).setFiles(path);
      await expectUploadedValid(page, "[", 60000);
      const button = page.locator("button", { hasText: action });
      await expect(button).toBeEnabled();

      await startLongTaskMonitor(page);
      const start = Date.now();
      await button.click();
      await expect(page.locator(".cm-content").nth(1)).toContainText(shown, {
        timeout: 60000,
      });
      const elapsed = Date.now() - start;
      // The frame after the result can still hold layout work
      await page.waitForTimeout(1000);
      const maxLongTask = await stopLongTaskMonitor(page);
      console.log(
        `10 MB ${name} ${action}: shown after ${String(elapsed)} ms, ` +
          `longest task ${String(Math.round(maxLongTask))} ms`,
      );
      expect(maxLongTask).toBeLessThanOrEqual(500);
    });
  }

  test("handles 10 MB file upload without crashing", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/");

    // Generate a 10+ MB file
    const largeText = generateJson(11 * 1024 * 1024);
    const largeBuffer = Buffer.from(largeText, "utf-8");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer: largeBuffer,
    });

    // Wait — page should not crash. Header should still be visible.
    await page.waitForTimeout(3000);
    await expect(page.getByText("Rectifier")).toBeVisible();
  });

  test("completes validation for a 1 MB valid file", async ({ page }) => {
    test.setTimeout(60000);
    await page.goto("/");

    const text = generateJson(1024 * 1024);
    const buffer = Buffer.from(text, "utf-8");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer,
    });

    // Wait for validation to complete
    await expectUploadedValid(page, '[{"k":0,', 30000);
  });

  test("completes validation for a 5 MB valid file", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const text = generateJson(5 * 1024 * 1024);
    const buffer = Buffer.from(text, "utf-8");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer,
    });

    await expectUploadedValid(page, '[{"k":0,', 60000);
  });

  test("completes validation for a 10 MB valid file within budget", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const text = generateJson(10 * 1024 * 1024);
    expect(Buffer.byteLength(text, "utf-8")).toBeLessThanOrEqual(10 * 1024 * 1024);

    const start = Date.now();
    await uploadJson(page, text);
    await expectUploadedValid(page, '[{"k":0,', 60000);
    const elapsed = Date.now() - start;
    console.log(`10 MB validation elapsed: ${String(elapsed)} ms`);

    expect(elapsed).toBeLessThanOrEqual(5000);
  });

  test("completes repair analysis for a 10 MB supported-invalid file within budget", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const validText = generateObjectJson(10 * 1024 * 1024);
    const invalidText = removeFirstPropertyComma(validText);
    expect(Buffer.byteLength(invalidText, "utf-8")).toBeLessThanOrEqual(
      10 * 1024 * 1024,
    );

    await uploadJson(page, invalidText);
    await expect(page.getByText(/missing comma/i).first()).toBeVisible({
      timeout: 60000,
    });

    const start = Date.now();
    await page.locator("button", { hasText: "Repair JSON" }).click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 60000 });
    const elapsed = Date.now() - start;
    console.log(`10 MB repair analysis elapsed: ${String(elapsed)} ms`);

    expect(elapsed).toBeLessThanOrEqual(10000);
  });

  for (const { build, dialog: title, error, last, name } of [
    ...Object.entries(PLAIN_WORD_SPEED_INPUTS).map(([name, { create }]) => ({
      build: () => create(10 * 1024 * 1024),
      dialog: "Review likely repair",
      error: /the word "John" may be text/i,
      last: undefined,
      name,
    })),
    {
      build: MEMORY_INPUTS["many assumptions"],
      dialog: "Review likely repair",
      error: /comments are not allowed/i,
      last: /^Assumption 1000000:/u,
      name: "a million comments",
    },
    {
      build: () => `["${"abcdefgh\n".repeat(999_000)}"]`,
      dialog: "Review likely repair",
      error: /line break/i,
      last: undefined,
      name: "999,000 line breaks in one text",
    },
    {
      build: () => `[${"None,     ".repeat(900_000)}[1,2,3`,
      dialog: "Choose a repair",
      error: /None/u,
      last: /^Assumption 900000:/u,
      name: "a choice and 900,000 words",
    },
  ]) {
    test(`keeps the page alive while it gets a repair with ${name}`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      await page.goto("/");
      const path = test.info().outputPath("large.json");
      await writeFile(path, build());
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Upload JSON" }).click();
      await (await chooser).setFiles(path);
      const repair = page.locator("button", { hasText: "Repair JSON" });
      await expect(page.getByText(error).first()).toBeVisible({ timeout: 60000 });

      await startLongTaskMonitor(page);
      const start = Date.now();
      await repair.click();
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible({ timeout: 60000 });
      const elapsed = Date.now() - start;
      if (last !== undefined) {
        await dialog.getByRole("button", { name: "Last assumptions" }).first().click();
        await expect(dialog.getByRole("button", { name: last }).first()).toBeVisible();
      }
      const maxLongTask = await stopLongTaskMonitor(page);
      console.log(
        `10 MB with ${name}: analysis ${String(elapsed)} ms, ` +
          `longest task ${String(Math.round(maxLongTask))} ms`,
      );

      expect(elapsed).toBeLessThanOrEqual(10000);
      expect(maxLongTask).toBeLessThanOrEqual(250);
    });
  }

  test("page remains interactive during worker processing", async ({ page }) => {
    await page.goto("/");

    const start = await page.evaluate(() => performance.now());

    await page.locator(".cm-content").click();
    await page.keyboard.type("42");

    await expect(page.getByRole("button", { name: "Upload JSON" })).toBeVisible({
      timeout: 5000,
    });

    const elapsed = await page.evaluate((startTime) => {
      return new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          resolve(performance.now() - startTime);
        });
      });
    }, start);
    console.log(`UI responsiveness elapsed: ${String(Math.round(elapsed))} ms`);

    expect(elapsed).toBeLessThanOrEqual(250);
  });

  test("keeps main-thread long tasks within budget during 10 MB validation", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const text = generateJson(10 * 1024 * 1024);
    // From a file on disk: an in-memory upload is decoded by Playwright on the
    // page's main thread and would count as a long task of the app.
    const path = test.info().outputPath("large.json");
    await writeFile(path, text);
    await startLongTaskMonitor(page);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload JSON" }).click();
    await (await chooser).setFiles(path);
    await expectUploadedValid(page, '[{"k":0,', 60000);
    const maxLongTaskMs = await stopLongTaskMonitor(page);
    console.log(
      `Max main-thread long task after upload: ${String(Math.round(maxLongTaskMs))} ms`,
    );

    expect(maxLongTaskMs).toBeLessThanOrEqual(500);
  });

  test("records JS heap after 10 MB validation", async ({ context, page }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const text = generateJson(10 * 1024 * 1024);
    await uploadJson(page, text);
    await expectUploadedValid(page, '[{"k":0,', 60000);

    const heapUsedBytes = await getJsHeapUsedSize(context, page);
    console.log(
      `10 MB validation JS heap used: ${String(Math.round(heapUsedBytes))} bytes`,
    );
    expect(heapUsedBytes).toBeGreaterThan(0);
  });

  test("large object view does not render every row", async ({ page }) => {
    await page.goto("/");

    // Use evaluate to inject content quickly
    const arrText = JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ i })));
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(arrText);

    await expect(page.getByText("JSON is valid")).toBeVisible({ timeout: 10000 });

    // Beautify then switch to Tree view
    await page.locator("button", { hasText: "Beautify" }).click();
    await page.waitForTimeout(2000);
    await page.getByRole("button", { name: "tree view" }).click();

    // Verify tree is visible (virtualized)
    await expect(page.getByRole("button", { name: /collapse/i }).first()).toBeVisible({
      timeout: 5000,
    });
  });
  test("shows a Beautify of a 10 MB array of small objects", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/");

    const { text } = generateSmallObjectArray(10 * 1024 * 1024);
    await uploadJson(page, text);
    await expectUploadedValid(page, text.slice(0, 20), 60000);
    const beautify = page.locator("button", { hasText: "Beautify" });
    await expect(beautify).toBeEnabled({ timeout: 60000 });

    const start = Date.now();
    await beautify.click();
    await expect(page.locator(".cm-content").nth(1)).toContainText('"id": 0,', {
      timeout: 60000,
    });
    console.log(
      `10 MB Beautify shown in editor after: ${String(Date.now() - start)} ms`,
    );
  });
});
