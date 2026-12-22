import { expect, test } from "@playwright/test";

import {
  analyze,
  engineRequests,
  importPgn,
  LONG_PGN,
  OPERA_PGN,
  openReview,
  stockfishWorkerCount,
} from "./helpers";

const OPERA_GAME = "Paul Morphy vs Duke Karl / Count Isouard";

test("a finished review is still there the next day, without the engine", async ({
  page,
}) => {
  await openReview(page, OPERA_PGN);
  const address = page.url();
  await analyze(page);
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  const accuracy = await page.locator("[data-accuracy-color]").allInnerTexts();
  const moves = await page
    .getByRole("button", { name: /^(White|Black) move/ })
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")),
    );
  expect(moves).toHaveLength(33);

  const requests = engineRequests(page);
  await page.goto("/library");
  const games = page.getByRole("list", { name: "Saved games" });
  await expect(games.getByRole("listitem")).toHaveCount(1);
  for (const value of accuracy) {
    await expect(games).toContainText(value.match(/\d+\.\d%/)![0]);
  }

  await games.getByRole("link", { name: OPERA_GAME }).click();
  for (const reopened of ["from the library", "after a reload"]) {
    await test.step(reopened, async () => {
      await expect(page).toHaveURL(address);
      await expect(
        page.getByText(/^Saved review from .* The engine did not run again\.$/),
      ).toBeVisible();
      expect(
        await page.locator("[data-accuracy-color]").allInnerTexts(),
      ).toEqual(accuracy);
      expect(
        await page
          .getByRole("button", { name: /^(White|Black) move/ })
          .evaluateAll((buttons) =>
            buttons.map((button) => button.getAttribute("aria-label")),
          ),
      ).toEqual(moves);
    });
    await page.reload();
  }
  expect(requests).toEqual([]);
  expect(await stockfishWorkerCount(page)).toBe(0);
});

test("the same game is saved once, and games that share their moves stay apart", async ({
  page,
}) => {
  await openReview(page, OPERA_PGN);
  const address = page.url();
  await analyze(page);
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  const requests = engineRequests(page);
  const reused = page.getByText(/The engine did not run again\.$/);

  // Written differently, but the same moves by the same players that day.
  const rewritten = OPERA_PGN.replace(
    '[White "Paul Morphy"]',
    '[Annotator "Someone"]\n[White "paul  morphy"]',
  )
    .replace("3. d4 Bg4", "3. d4 $1 (3. Bc4) Bg4 {A comment}")
    .replace(/\n(?=\d+\.)/g, " ");
  await importPgn(page, rewritten);
  await expect(page).toHaveURL(address);
  await expect(reused).toBeVisible();

  // Another pair played the same moves: their own game, but nothing new to
  // analyze.
  await importPgn(
    page,
    OPERA_PGN.replace("Paul Morphy", "Student").replace(
      "Duke Karl / Count Isouard",
      "Teacher",
    ),
  );
  await expect(page).not.toHaveURL(address);
  await expect(reused).toBeVisible();
  expect(requests).toEqual([]);

  await page.goto("/library");
  const games = page.getByRole("list", { name: "Saved games" });
  await expect(games.getByRole("listitem")).toHaveCount(2);
  await expect(games.getByRole("link", { name: OPERA_GAME })).toBeVisible();
  await expect(
    games.getByRole("link", { name: "Student vs Teacher" }),
  ).toBeVisible();
});

test("an analysis cut short by a reload leaves nothing half done", async ({
  page,
}) => {
  await openReview(page, LONG_PGN);
  await page.getByRole("button", { name: "Analyze Game" }).click();
  await expect(page.getByText(/Analyzing [1-9]\d* \/ \d+ steps/)).toBeVisible();
  await page.reload();
  await expect(page.getByText("Engine review has not been run.")).toBeVisible();
  await expect.poll(() => stockfishWorkerCount(page)).toBe(0);
  await page.goto("/library");
  await expect(page.getByRole("listitem")).toContainText("Not analyzed yet");
});

test("another tab's review arrives without a second analysis", async ({
  context,
}) => {
  const here = await context.newPage();
  await openReview(here, OPERA_PGN);
  const requests = engineRequests(here);
  const there = await context.newPage();
  await there.goto(here.url());
  await analyze(there);
  await expect(
    here.getByRole("button", { name: "Analyze Again" }),
  ).toBeVisible();
  await expect(here.locator("[data-accuracy-color=white]")).toContainText(
    /\d+\.\d%/,
  );
  expect(requests).toEqual([]);

  // Removing a game here empties the list over there.
  await there.goto("/library");
  await here.goto("/library");
  await here.getByRole("button", { name: `Remove ${OPERA_GAME}` }).click();
  await expect(
    there.getByRole("heading", { name: "No games yet" }),
  ).toBeVisible();
  await here.getByRole("button", { name: "Undo" }).click();
  await expect(there.getByRole("link", { name: OPERA_GAME })).toBeVisible();
});

test("a full disk costs the saving, never the review", async ({ page }) => {
  await page.goto("/");
  await page.waitForTimeout(500);
  // Room for the game, but not for what the engine finds.
  const origin = new URL(page.url()).origin;
  const usage = await page.evaluate(
    async () => (await navigator.storage.estimate()).usage ?? 0,
  );
  const session = await page.context().newCDPSession(page);
  await session.send("Storage.overrideQuotaForOrigin", {
    origin,
    quotaSize: usage + 12_000,
  });

  await openReview(page, OPERA_PGN);
  await expect(page.getByText(/^Kept in this tab only/)).toHaveCount(0);
  await analyze(page);
  await expect(
    page.getByText(
      "Kept in this tab only: the browser has no storage space left for Chessed.",
    ),
  ).toBeVisible();
  await expect(page.locator("[data-accuracy-color=white]")).toContainText(
    /\d+\.\d%/,
  );

  // Until the tab closes, the review is as good as saved.
  const requests = engineRequests(page);
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("link", { name: OPERA_GAME }).click();
  await expect(page.getByText(/The engine did not run again\.$/)).toBeVisible();
  expect(requests).toEqual([]);

  // Afterwards the game is still there, and says what it is missing.
  await page.goto("/library");
  await expect(page.getByRole("listitem")).toContainText("Not analyzed yet");
});

test("a browser without storage still reviews games", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { value: undefined });
  });
  await openReview(page, OPERA_PGN);
  await analyze(page);
  await expect(
    page.getByText(
      "Kept in this tab only: Chessed cannot store anything in this browser right now.",
    ),
  ).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("link", { name: OPERA_GAME })).toBeVisible();
});
