import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import {
  analyze,
  engineRequests,
  importPgn,
  OPERA_PGN,
  SHORT_PGN,
  stockfishWorkerCount,
} from "./helpers";

const OPERA_GAME = "Paul Morphy vs Duke Karl / Count Isouard";

/** Changes saved records behind Chessed's back, as a failing disk might. */
async function tamper(
  page: Page,
  store: "games" | "analyses",
  field: string,
  value: unknown,
): Promise<void> {
  await page.evaluate(
    ({ field, store, value }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("chessed");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction(store, "readwrite");
          const cursor = transaction.objectStore(store).openCursor();
          cursor.onsuccess = () => {
            if (!cursor.result) return;
            cursor.result.update({ ...cursor.result.value, [field]: value });
            cursor.result.continue();
          };
          transaction.oncomplete = () => {
            database.close();
            resolve();
          };
          transaction.onerror = () => reject(transaction.error);
        };
      }),
    { field, store, value },
  );
}

test("freeing up space keeps the numbers and asks before analyzing again", async ({
  page,
}) => {
  await page.goto("/library");
  const row = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: OPERA_GAME }) });
  const accuracies = async () => (await row.innerText()).match(/\d+\.\d%/g);
  const before = await accuracies();
  expect(before).toHaveLength(2);

  await page.goto("/settings");
  await page.getByRole("button", { name: /^Remove \d+ KB$/ }).click();
  await expect(
    page.getByText(/^Remove the analysis of 2 games\?/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove the analysis" }).click();
  await expect(page.getByText("Analysis data was removed.")).toBeFocused();

  await page.goto("/library");
  await expect(row).toContainText("Engine data removed to save space.");
  expect(await accuracies()).toEqual(before);
  const requests = engineRequests(page);
  await row.getByRole("link", { name: OPERA_GAME }).click();
  await expect(
    page.getByText(/^The engine data from .* was removed to save space\./),
  ).toBeVisible();
  expect(requests).toEqual([]);
  expect(await stockfishWorkerCount(page)).toBe(0);
  await analyze(page);
  await expect(page.getByText("Saved on this device.")).toBeVisible();
});

test("starting over takes a second thought, and then takes everything", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await other.goto("/library");
  await expect(other.getByRole("link", { name: OPERA_GAME })).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("button", { name: "Remove all games" }).click();
  await expect(page.getByRole("button", { name: "Keep them" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(other.getByRole("link", { name: OPERA_GAME })).toBeVisible();

  await page.getByRole("button", { name: "Remove all games" }).click();
  await page.getByRole("button", { name: "Remove 2 games" }).click();
  await expect(page.getByText("All saved games were removed.")).toBeFocused();
  await expect(
    other.getByRole("heading", { name: "No games yet" }),
  ).toBeVisible();
  await page.goto("/practice");
  await expect(
    page.getByRole("heading", { name: "Practice the moves you missed" }),
  ).toBeVisible();
});

test("with saving turned off, a game stays in its tab until it is on again", async ({
  context,
  page,
}) => {
  const saving = page.getByRole("switch", {
    name: "Save games on this device",
  });
  const games = (tab: Page) =>
    tab.getByRole("list", { name: "Saved games" }).getByRole("listitem");
  await page.goto("/settings");
  await saving.click();
  await importPgn(page, SHORT_PGN);
  await expect(
    page.getByText(
      "Kept until you reload or close this tab: saving is turned off in Settings.",
    ),
  ).toBeVisible();
  await analyze(page);
  await page.getByRole("link", { name: "Library" }).click();
  await expect(games(page)).toHaveCount(3);
  const other = await context.newPage();
  await other.goto("/library");
  await expect(games(other)).toHaveCount(2);

  await page.getByRole("link", { name: "Settings" }).click();
  await saving.click();
  await page.getByRole("link", { name: "Library" }).click();
  await games(page)
    .filter({ hasText: "this tab only" })
    .getByRole("link")
    .click();
  // It moves over with its review, and the other tab hears about it.
  await expect(page.getByText(/The engine did not run again\.$/)).toBeVisible();
  await expect(games(other)).toHaveCount(3);
  await expect(other.getByText("Not analyzed yet")).toHaveCount(0);
  await expect(other.getByText(/this tab only/)).toHaveCount(0);
});

test("a damaged review is discarded and can be rebuilt", async ({ page }) => {
  await page.goto("/library");
  await tamper(page, "analyses", "evidence", '{"positions":[]}');
  await page.getByRole("link", { name: OPERA_GAME }).click();
  await expect(
    page.getByText("The saved review was damaged and has been discarded."),
  ).toBeVisible();
  await expect(page.locator("[data-accuracy-color=white]")).toContainText("—");
  await analyze(page);
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/The engine did not run again\.$/)).toBeVisible();
});

test("a damaged game is rebuilt from its moves, and only without them given up", async ({
  page,
}) => {
  await page.goto("/library");
  const games = page.getByRole("list", { name: "Saved games" });
  await tamper(page, "games", "white", 7);
  await page.reload();
  await expect(games.getByRole("link", { name: OPERA_GAME })).toBeVisible();
  await expect(games.getByRole("listitem")).toHaveCount(2);

  await tamper(page, "games", "pgn", "nothing like a game");
  await tamper(page, "games", "white", 7);
  await page.reload();
  await expect(
    page.getByText("2 saved games are damaged and cannot be opened."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove them" }).click();
  await expect(
    page.getByRole("heading", { name: "No games yet" }),
  ).toBeVisible();
  await importPgn(page, OPERA_PGN);
  await page.goto("/library");
  await expect(games.getByRole("link", { name: OPERA_GAME })).toBeVisible();
});

test("a library written by a newer Chessed is left alone", async ({ page }) => {
  await page.goto("/icon.png");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("chessed", 99);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          opening.result.close();
          resolve();
        };
      }),
  );
  await page.goto("/library");
  await expect(
    page.getByRole("heading", { name: "Your saved games cannot be reached" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Reload this page");
  const kept = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open("chessed");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const count = database
            .transaction("games")
            .objectStore("games")
            .count();
          count.onsuccess = () => {
            database.close();
            resolve(count.result);
          };
        };
      }),
  );
  expect(kept).toBe(2);
});
