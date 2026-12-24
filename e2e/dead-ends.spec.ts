import { expect, test } from "@playwright/test";

import { importPgn, SHORT_PGN } from "./helpers";

test("an address without a page leads back to the games", async ({ page }) => {
  const response = await page.goto("/games/that-never-were");
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "There is no page at this address" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to your library" }).click();
  await expect(
    page.getByRole("heading", { name: "No games yet" }),
  ).toBeVisible();
});

for (const area of ["review", "practice"]) {
  test(`a link to ${area} a game this browser does not have says so`, async ({
    page,
  }) => {
    await page.goto(`/${area}/0123456789abcdef0123456789abcdef`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Game not found" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Open a game" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
}

test("a page that crashes says so and can be tried again", async ({ page }) => {
  await importPgn(page, `[Date "2026.09.14"]\n${SHORT_PGN.trim()}`);
  // No known input crashes a page, so this breaks what the dates rely on.
  await page.addInitScript(() => {
    const works = Object.getOwnPropertyDescriptor(
      Intl.DateTimeFormat.prototype,
      "format",
    )!;
    const install = (format: PropertyDescriptor) =>
      Object.defineProperty(Intl.DateTimeFormat.prototype, "format", format);
    install({
      configurable: true,
      get: () => {
        throw new Error("Broken on purpose");
      },
    });
    Object.assign(window, { __chessedRepair: () => install(works) });
  });
  await page.goto("/library");
  await expect(
    page.getByRole("heading", { level: 1, name: "This page stopped working" }),
  ).toBeVisible();
  await expect(
    page.getByText("Your saved games are not affected."),
  ).toBeVisible();
  await page.evaluate(() =>
    (
      window as typeof window & { __chessedRepair: () => void }
    ).__chessedRepair(),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: "Alice vs Bob" })).toBeVisible();
});
