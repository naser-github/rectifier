import { expect, test, type Locator, type Page } from "@playwright/test";

const BROKEN = '{\n  "a": 1\n  "b": 2\n}';
const USER_EXAMPLE = [
  "{",
  '  "name: "John",',
  '  "active": true',
  '  "contact": {',
  '    "city": "Dhaka",',
  '    "email": "john@example.com',
  "  }",
  '  "roles": [',
  '    "editor',
  '    "viewer',
  "  ]",
  "}",
].join("\n");
const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
];
const ACTIONS = ["Beautify", "Minify", "Convert to YAML", "Repair JSON"];

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("element has no box");
  return found;
};

const overlaps = async (a: Locator, b: Locator): Promise<boolean> => {
  const [first, second] = [await box(a), await box(b)];
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
};

/** Visible controls that the opener lies on top of. */
const controlsUnder = (opener: Locator): Promise<string[]> =>
  opener.evaluate((node) => {
    const own = node.getBoundingClientRect();
    return [...document.querySelectorAll('button, input, [role="tab"], .cm-content')]
      .filter((other) => {
        const rect = other.getBoundingClientRect();
        return (
          other !== node &&
          rect.width > 0 &&
          rect.left < own.right &&
          own.left < rect.right &&
          rect.top < own.bottom &&
          own.top < rect.bottom
        );
      })
      .map((other) => other.getAttribute("aria-label") ?? other.textContent);
  });

const upload = async (page: Page, name: string, text: string): Promise<void> => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload JSON" }).click();
  await (
    await chooser
  ).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
};

for (const viewport of WIDTHS) {
  const { width } = viewport;
  const isWide = width >= 1024;

  test(`schema drawer at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const tray = page.getByRole("region", { name: "Validation status" });
    await expect(tray).toContainText("JSON is valid");

    const opener = page.getByRole("button", { name: "Schema", exact: true });
    await expect(opener).toHaveCount(1);
    expect(await controlsUnder(opener)).toEqual([]);

    await opener.click();
    const drawer = page.getByRole("dialog", { name: "JSON Schema" });
    await expect(page.getByRole("textbox", { name: "Schema text" })).toBeFocused();
    const panel = await box(drawer);
    // The frame insets the page from 1024px; below, the paper is the window.
    const paper = await box(page.getByTestId("paper"));
    expect(panel.x + panel.width).toBe(paper.x + paper.width);
    expect(panel.width).toBe(isWide ? 390 : width);
    const header = await box(page.locator("header"));
    expect(panel.y).toBe(header.y + header.height);
    expect(panel.y + panel.height).toBe(paper.y + paper.height);

    if (isWide) {
      for (const name of ACTIONS) {
        const action = page.getByRole("button", { exact: true, name });
        expect(await overlaps(action, drawer), name).toBe(false);
      }
      await expect(drawer).not.toHaveAttribute("aria-modal");
    } else {
      await expect(drawer).toHaveAttribute("aria-modal", "true");
      for (let press = 0; press < 8; press += 1) {
        await page.keyboard.press("Tab");
        expect(
          await drawer.evaluate((node) => node.contains(document.activeElement)),
        ).toBe(true);
      }
    }

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(opener).toBeFocused();

    // Escape with the close button focused, where its tooltip is open
    await opener.press("Enter");
    await page.getByRole("button", { name: "Close schema drawer" }).focus();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(opener).toBeFocused();

    await opener.click();
    await page.getByRole("button", { name: "Close schema drawer" }).click();
    await expect(opener).toBeFocused();
  });

  test(`status tray at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const tray = page.getByRole("region", { name: "Validation status" });
    await expect(tray).toContainText("JSON is valid");

    await page.getByRole("button", { name: "Clear input" }).click();
    await expect(tray).toContainText("No JSON yet");

    await upload(page, "broken.json", BROKEN);
    await expect(tray).toContainText("1 error");
    await upload(page, "notes.txt", "x");
    await expect(tray.getByRole("alert")).toContainText("Only .json files");

    const goTo = tray.getByRole("button", { name: "Go to error" });
    // Below 1024px the page scrolls, so a control may first be brought up.
    const bringUp = async (control: Locator): Promise<void> => {
      if (!isWide) {
        await control.evaluate((node) => {
          node.scrollIntoView({ block: "center" });
        });
      }
      await expect(control).toBeInViewport({ ratio: 1 });
    };
    await bringUp(goTo);
    await goTo.click();
    await expect(page.locator(".cm-content").first()).toBeFocused();
    await page.keyboard.type("#");
    await expect(page.locator(".cm-line").nth(2)).toHaveText('  #"b": 2');

    for (const name of ACTIONS) {
      await bringUp(page.getByRole("button", { exact: true, name }));
    }
  });
}

test("an open drawer becomes a sheet and returns focus after a resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Schema", exact: true }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.getByRole("dialog", { name: "JSON Schema" });
  await expect(drawer).toHaveAttribute("aria-modal", "true");
  await page.getByRole("button", { name: "Close schema drawer" }).click();

  await expect(page.getByRole("button", { name: "Schema", exact: true })).toBeFocused();
});

test("a missing closing quote is named, and Go to error puts the caret there", async ({
  page,
}) => {
  await page.goto("/");
  await upload(page, "example.json", USER_EXAMPLE);

  const tray = page.getByRole("region", { name: "Validation status" });
  await expect(tray).toContainText('A closing quote may be missing after "name".');
  await expect(tray).toContainText("Line 2, Col 3");
  await expect(
    page.getByRole("button", { name: "Repair JSON", exact: true }),
  ).toBeEnabled();

  await tray.getByRole("button", { name: "Go to error" }).first().click();
  await expect(page.locator(".cm-content").first()).toBeFocused();
  await page.keyboard.type("#");
  await expect(page.locator(".cm-line").nth(1)).toHaveText('  #"name: "John",');
});

test("the note about more errors is readable at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await upload(page, "example.json", "[1} @");

  const tray = page.getByRole("region", { name: "Validation status" });
  const note = tray.getByText("More errors may appear after you fix this one.");
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeInViewport({ ratio: 1 });

  const [noteBox, trayBox] = [await box(note), await box(tray)];
  expect(noteBox.x).toBeGreaterThanOrEqual(trayBox.x);
  expect(noteBox.x + noteBox.width).toBeLessThanOrEqual(trayBox.x + trayBox.width);
  // Nothing cuts the text or lies on top of it.
  expect(await note.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
    true,
  );
  expect(
    await note.evaluate((node) => {
      const { left, top, width, height } = node.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2) === node;
    }),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("a long property name stays inside the error list at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await upload(page, "long-name.json", `{${"x".repeat(60)}:1}`);

  const list = page.getByRole("list", { name: "Validation errors" });
  await expect(list).toContainText("needs double quotes.");
  const { content, visible } = await list.evaluate((node) => ({
    content: node.scrollWidth,
    visible: node.clientWidth,
  }));
  expect(content).toBeLessThanOrEqual(visible);
});
