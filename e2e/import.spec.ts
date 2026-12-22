import { expect, test } from "@playwright/test";

import {
  analyze,
  clickSquares,
  dragPiece,
  engineRequests,
  OPERA_PGN,
  SHORT_PGN,
} from "./helpers";

test("a Chess.com game opens from the player's side and is known afterwards", async ({
  page,
}) => {
  await page.route("**/api/chesscom/*/profile", (route) =>
    route.fulfill({
      json: { username: "Player", avatarUrl: null, profileUrl: null },
    }),
  );
  await page.route("**/api/chesscom/*/games", (route) =>
    route.request().url().includes("/nobody/")
      ? route.fulfill({
          status: 404,
          json: { error: "Chess.com player not found." },
        })
      : route.fulfill({
          json: {
            username: "Bob",
            games: [
              {
                id: "100001",
                url: "https://www.chess.com/game/live/100001",
                pgn: SHORT_PGN,
                white: { username: "Alice", rating: 1500, result: "resigned" },
                black: { username: "Bob", rating: 1520, result: "win" },
                date: "2026-09-14T10:00:00.000Z",
                result: "0-1",
                playerColor: "black",
                timeControl: "180+2",
                timeClass: "blitz",
              },
              {
                id: "100002",
                url: "https://www.chess.com/game/live/100002",
                white: { username: "Bob", result: "win" },
                black: { username: "Carol", result: "resigned" },
              },
            ],
          },
        }),
  );
  await page.goto("/");
  await page.waitForTimeout(500);
  const username = page.getByRole("textbox", { name: "Chess.com username" });
  await username.fill("nobody");
  await username.press("Enter");
  await expect(page.getByText("Chess.com player not found.")).toBeVisible();

  await username.fill("bob");
  await username.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Recent games of Bob" }),
  ).toBeFocused();
  await expect(page.getByText("Chess.com player not found.")).toHaveCount(0);
  await expect(
    page.getByText("1 game without moves is left out."),
  ).toBeVisible();
  const games = page.getByRole("list", { name: "Recent games of Bob" });
  await expect(games.getByRole("listitem")).toHaveCount(1);
  await expect(games).toContainText("Blitz 3+2, Sep 14, 2026");
  await games.getByRole("button", { name: "Alice vs Bob" }).click();

  await expect(page).toHaveURL(/\/review\//);
  const address = page.url();
  await expect(page.locator("[data-board-orientation]")).toHaveAttribute(
    "data-board-orientation",
    "black",
  );
  await expect(page.getByLabel("Your side")).toHaveValue("black");
  await analyze(page);
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  const accuracy = await page
    .locator("[data-accuracy-color=black]")
    .innerText();

  // The list waits where it was left, and now knows about the review.
  const requests = engineRequests(page);
  await page.goBack();
  await expect(games).toContainText(accuracy.match(/\d+\.\d%/)![0]);
  await games.getByRole("button", { name: "Alice vs Bob" }).click();
  await expect(page).toHaveURL(address);
  await expect(page.getByText(/The engine did not run again\.$/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("a file with several games offers a choice, and says what is wrong with one", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForTimeout(500);
  await page.locator("input[type=file]").setInputFiles({
    name: "club.pgn",
    mimeType: "application/x-chess-pgn",
    buffer: Buffer.from(
      [
        '[White "Broken"]\n[Black "Game"]\n[Result "*"]\n\n1. e4 e5 2. Ke3 *',
        OPERA_PGN,
        SHORT_PGN,
      ].join("\n\n"),
    ),
  });
  const games = page.getByRole("list", { name: "3 games in club.pgn" });
  await expect(games.getByRole("listitem")).toHaveCount(3);
  await games.getByRole("button", { name: "Broken vs Game" }).click();
  await expect(games).toContainText(
    "Ke3 is not a legal move where this game plays it.",
  );
  await expect(page).toHaveURL(/\/$/);

  await games.getByRole("button", { name: /^Paul Morphy vs/ }).click();
  await expect(page).toHaveURL(/\/review\//);
  await expect(
    page.getByRole("button", { name: /^White move Rd8#/ }),
  ).toBeVisible();
  // Only the chosen game was brought in.
  await page.goto("/library");
  await expect(page.getByRole("listitem")).toHaveCount(1);
});

test("a game pasted without a connection is kept, not lost", async ({
  context,
  page,
}) => {
  await page.goto("/");
  await page.waitForTimeout(500);
  await context.setOffline(true);
  await page.getByRole("textbox", { name: "PGN" }).fill(SHORT_PGN);
  const open = page.getByRole("button", { name: "Open PGN in review" });
  await open.click();
  await expect(page.getByText(/^You are offline/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Alice vs Bob" })).toBeVisible();

  await context.setOffline(false);
  await open.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Alice vs Bob" }),
  ).toBeVisible();
});

test("the example on the first visit plays through without an engine", async ({
  page,
}) => {
  const requests = engineRequests(page);
  await page.goto("/");
  await page.waitForTimeout(500);
  await expect(
    page.getByRole("heading", { name: "Find the checkmate in two" }),
  ).toBeVisible();
  await clickSquares(page, "d1", "d7");
  await expect(
    page.getByText("Rxd7 does not force checkmate in two."),
  ).toBeVisible();
  await clickSquares(page, "b3", "b8");
  await expect(page.getByText("Now finish the game.")).toBeVisible();
  await expect(
    page.getByRole("gridcell", { name: "b8, black knight" }),
  ).toBeVisible();
  await dragPiece(page, "d1", "d8");
  await expect(page.getByRole("heading", { name: "Checkmate" })).toBeVisible();
  expect(requests).toEqual([]);
});
