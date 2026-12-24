import type { Locator } from "@playwright/test";

import { expect, test } from "./fixtures";
import { importPgn, pageErrors, SHORT_PGN, SOAK_PGN } from "./helpers";

const GAME = "Alice vs Bob";

test.describe("in a high contrast mode", () => {
  test.use({ contextOptions: { forcedColors: "active" } });

  const background = (element: Locator) =>
    element.evaluate((node) => getComputedStyle(node).backgroundColor);
  const outline = (element: Locator) =>
    element.evaluate((node) => getComputedStyle(node).outlineStyle);

  test("the board keeps its colors, and the current move is outlined", async ({
    page,
  }) => {
    await page.goto("/library");
    await page.getByRole("link", { name: GAME }).click();
    const move = page.getByRole("button", { name: /^Black move Nh5/ });
    await move.click();
    await expect(move).toHaveAttribute("aria-current", "step");

    const square = (name: string) =>
      page.locator(`[data-board-orientation] [data-square="${name}"]`);
    expect(await background(square("a1"))).not.toBe(
      await background(square("a2")),
    );
    // Where the last move came from and went to, next to a square of its color.
    for (const marked of ["f6", "h5"]) {
      const mark = square(marked).locator("> div").first();
      expect(await background(mark), marked).toMatch(/^rgba\(255, 107, 26/);
    }
    expect(await outline(move)).toBe("solid");
    expect(
      await outline(page.getByRole("button", { name: /^White move Bxf7/ })),
    ).toBe("none");

    await page.getByRole("link", { name: "Library" }).click();
    const here = page.getByRole("navigation").locator('[aria-current="page"]');
    await expect(here).toHaveText("Library");
    expect(await outline(here)).toBe("solid");
  });
});

test("the browser tab names the game that is open", async ({ page }) => {
  await page.goto("/library");
  await expect(page).toHaveTitle("Library | Chessed");
  await page.getByRole("link", { name: GAME }).click();
  await expect(page).toHaveTitle(`${GAME} | Chessed`);
  await page
    .getByRole("complementary")
    .getByRole("link", { name: /^Practice your/ })
    .click();
  await expect(page).toHaveTitle(`Practice: ${GAME} | Chessed`);
  await page.goBack();
  await expect(page).toHaveTitle(`${GAME} | Chessed`);
  await page.goBack();
  await expect(page).toHaveTitle("Library | Chessed");
  await page.goForward();
  await expect(page).toHaveTitle(`${GAME} | Chessed`);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveTitle("Settings | Chessed");
});

test.describe("with the keyboard alone", () => {
  test("the menu can be skipped, without a frame around the page", async ({
    page,
  }) => {
    await page.goto("/library");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Skip to content" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    const content = page.locator("#content");
    await expect(content).toBeFocused();
    expect(
      await content.evaluate((node) => getComputedStyle(node).outlineStyle),
    ).toBe("none");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Open a game" })).toBeFocused();
  });

  test("an analysis is started, stopped, and seen through", async ({
    page,
  }) => {
    await importPgn(page, SHORT_PGN);
    const message = page.locator('[role="status"][data-state]');
    const focused = page.locator(":focus");
    await page.getByRole("button", { name: "Analyze Game" }).focus();
    await page.keyboard.press("Enter");
    await expect(message).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(focused).toHaveText("Cancel analysis");
    await page.keyboard.press("Enter");
    await expect(message).toContainText("Analysis was cancelled");
    await expect(message).toBeFocused();

    await page.keyboard.press("Tab");
    await expect(focused).toHaveText("Analyze Again");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(focused).toHaveText("Cancel analysis");
    // The button goes away by itself this time.
    await expect(message).toContainText("Review finished.");
    await expect(message).toBeFocused();
  });

  test("a held arrow key is not too much for a slow device", async ({
    context,
    page,
  }) => {
    const errors = pageErrors(page);
    await importPgn(page, SOAK_PGN);
    await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
    const devtools = await context.newCDPSession(page);
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 8 });
    const arrow = {
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    };
    // As fast as they come, without waiting for the page to keep up.
    await Promise.all(
      Array.from({ length: 200 }, (_, index) =>
        devtools.send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          autoRepeat: index > 0,
          ...arrow,
        }),
      ),
    );
    await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", ...arrow });
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
    expect(errors).toEqual([]);
  });
});

test.describe("on a first visit", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the exercise is solved, and started over, with the keyboard alone", async ({
    page,
  }) => {
    await page.goto("/");
    const square = (name: string) =>
      page.getByRole("gridcell", { name: new RegExp(`^${name}\\b`) });
    const again = page.getByRole("button", { name: "Play it again" });
    for (let round = 0; round < 2; round += 1) {
      for (const name of ["b3", "b8"]) {
        await square(name).focus();
        await page.keyboard.press("Enter");
      }
      // Black answers first, and the board takes no moves until then.
      await expect(square("b8")).toHaveAccessibleName("b8, black knight");
      await expect(square("b8")).toBeFocused();
      for (const name of ["d1", "d8"]) {
        await square(name).focus();
        await page.keyboard.press("Enter");
      }
      await expect(again).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(square("d8")).toBeFocused();
    }
  });
});

test("focus follows a click without showing itself", async ({ page }) => {
  const ring = () =>
    page.evaluate(() => {
      const { activeElement } = document;
      return {
        on: activeElement?.textContent,
        visible: activeElement?.matches(":focus-visible"),
      };
    });
  await page.goto("/library");
  await page.getByRole("button", { name: `Remove ${GAME}` }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  expect(await ring()).toEqual({ on: "Undo", visible: false });
  await page.getByRole("button", { name: "Undo" }).click();
  const row = page.getByRole("link", { name: GAME });
  await expect(row).toBeFocused();
  expect(await ring()).toEqual({ on: "", visible: false });
  await page.getByLabel("Favorites only").check();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("status")).toBeFocused();
  expect(await ring()).toEqual({ on: "2 games", visible: false });
});
