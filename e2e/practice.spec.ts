import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import {
  analyze,
  clickSquares,
  dragPiece,
  importPgn,
  stockfishWorkerCount,
} from "./helpers";

const status = (page: Page) => page.getByRole("status");
const square = (page: Page, name: string) =>
  page.getByRole("gridcell", { name: new RegExp(`^${name}\\b`) });

/** Reviews a game with one exercise and opens its practice. */
async function practiceOnlyMistake(page: Page, pgn: string): Promise<void> {
  await importPgn(page, pgn);
  await analyze(page);
  await page
    .getByRole("link", { name: /^Practice (White|Black)'s mistake$/ })
    .first()
    .click();
  await expect(page.getByText("Position 1 of 1")).toBeVisible();
}

test("a player works through the mistakes of a saved game", async ({
  page,
}) => {
  await page.goto("/library");
  await page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "Alice vs Bob" }) })
    .getByRole("link", { name: "Practice your 2 mistakes" })
    .click();

  await test.step("the exercise is the position before the mistake", async () => {
    await expect(page.getByText("Position 1 of 2")).toBeVisible();
    await expect(status(page)).toContainText("Move 15, Black to move");
    await expect(page.locator("[data-board-orientation]")).toHaveAttribute(
      "data-board-orientation",
      "black",
    );
    await expect(square(page, "f6")).toHaveAccessibleName("f6, black knight");
    await expect(square(page, "f7")).toHaveAccessibleName("f7, white bishop");
    await expect(page.getByRole("region", { name: "Explore" })).toHaveCount(0);
  });

  await test.step("the move from the game is no answer", async () => {
    await dragPiece(page, "f6", "h5");
    await expect(status(page)).toContainText("That is the game move");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(square(page, "f6")).toHaveAccessibleName("f6, black knight");
  });

  await test.step("an improvement can still fall short", async () => {
    await dragPiece(page, "c8", "b8");
    await expect(status(page)).toContainText("Better, but not enough");
    await page.getByRole("button", { name: "Try again" }).click();
  });

  await test.step("a hint, then the engine's choice by clicking", async () => {
    await page.getByRole("button", { name: "Hint" }).click();
    await expect(status(page)).toContainText("Try the knight on g6.");
    await clickSquares(page, "g6");
    await expect(
      page.getByRole("gridcell", { name: /possible move$/ }),
    ).toHaveCount(4);
    await clickSquares(page, "f4");
    await expect(status(page)).toContainText("Best move");
  });

  await test.step("the lines can be explored and evaluated", async () => {
    const explorer = page.getByRole("region", { name: "Explore the lines" });
    await expect(explorer.getByRole("listitem")).toHaveCount(2);
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByText("Before move 15")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(square(page, "f4")).toHaveAccessibleName("f4, black knight");
    // A move that none of the lines continue with starts one of its own.
    await dragPiece(page, "g1", "h1");
    await expect(explorer.getByRole("listitem")).toHaveCount(3);
    await explorer.getByRole("button", { name: "Evaluate position" }).click();
    await expect(explorer.getByText(/at depth 16/)).toBeVisible();
  });

  await test.step("a second-best move that costs little is accepted", async () => {
    await page.getByRole("button", { name: "Next position" }).click();
    await expect(page.getByText("Position 2 of 2")).toBeVisible();
    await expect(status(page)).toContainText("Move 17, Black to move");
    await dragPiece(page, "h6", "h5");
    await expect(status(page)).toContainText("Good move");
    await page.getByRole("button", { name: "Finish" }).click();
  });

  await test.step("the summary counts what was solved, and how", async () => {
    await expect(
      page.getByRole("heading", { name: "2 of 2 solved" }),
    ).toBeFocused();
    const results = page.locator("[data-result]");
    await expect(results).toHaveCount(2);
    await expect(results.nth(0)).toContainText("15... Nh5");
    await expect(results.nth(0)).toContainText("Solved on try 3");
    await expect(results.nth(1)).toContainText("17... Qf7");
    await expect(results.nth(1)).toContainText("Solved on the first try");
    await expect.poll(() => stockfishWorkerCount(page)).toBe(0);
  });

  await test.step("the results outlive the page", async () => {
    await page.goto("/practice");
    await expect(
      page
        .getByRole("list", { name: "Solved" })
        .getByRole("link", { name: "Alice vs Bob" }),
    ).toBeVisible();
    await page.goto("/library");
    await page.getByLabel("Analysis").selectOption("Left to practice");
    await expect(page.getByRole("link", { name: "Alice vs Bob" })).toHaveCount(
      0,
    );
  });
});

test("practice needs neither a pointer nor sight of the board", async ({
  page,
}) => {
  await page.goto("/library");
  await page.getByRole("link", { name: "Practice your 2 mistakes" }).click();
  await expect(page.getByText("Position 1 of 2")).toBeVisible();

  const focused = page.locator(":focus");
  for (let press = 0; press < 20; press += 1) {
    await page.keyboard.press("Tab");
    if ((await focused.getAttribute("role")) === "gridcell") break;
  }
  await expect(focused).toHaveAccessibleName("c8, black king");
  // The board is seen from Black's side: up goes down the ranks.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(focused).toHaveAccessibleName("g6, black knight");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(focused).toHaveAccessibleName("f4, empty, possible move");
  await page.keyboard.press("Enter");
  await expect(status(page)).toContainText("Best move");

  // Focus waits on what comes next, so Enter is enough to go on.
  await expect(focused).toHaveAccessibleName("Next position");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Position 2 of 2")).toBeVisible();
  const entry = page.getByRole("textbox", { name: "Your move" });
  for (let press = 0; press < 5; press += 1) {
    if (await entry.evaluate((field) => field === document.activeElement)) {
      break;
    }
    await page.keyboard.press("Tab");
  }
  await expect(entry).toBeFocused();
  await page.keyboard.type("Rxh1");
  await page.keyboard.press("Enter");
  const refusal = page.getByRole("alert").getByText(/is not a legal move here/);
  await expect(refusal).toBeInViewport({ ratio: 1 });
  await entry.fill("");
  await expect(refusal).toHaveCount(0);
  await page.keyboard.type("Rdf8");
  await page.keyboard.press("Enter");
  await expect(status(page)).toContainText("Best move");
  await expect(focused).toHaveAccessibleName("Finish");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "2 of 2 solved" }),
  ).toBeFocused();
});

const SETUP = (fen: string) => `[White "Alice"]
[Black "Bob"]
[SetUp "1"]
[FEN "${fen}"]`;

test("promotion: the piece decides, after a study by Saavedra", async ({
  page,
}) => {
  // A queen lets Black force stalemate, which is how this version ends.
  await practiceOnlyMistake(
    page,
    `${SETUP("8/2P5/8/8/3r4/8/2K5/k7 w - - 0 6")}
[Result "1/2-1/2"]

6. c8=Q Rc4+ 7. Qxc4 1/2-1/2`,
  );
  await expect(status(page)).toContainText("Move 6, White to move");
  const chooser = page.getByRole("dialog", { name: "Promote to" });
  await dragPiece(page, "c7", "c8");
  await expect(chooser.getByRole("button", { name: "Queen" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chooser).toHaveCount(0);
  await expect(status(page)).toContainText("Move 6, White to move");

  await clickSquares(page, "c7", "c8");
  await chooser.getByRole("button", { name: "Queen" }).click();
  await expect(status(page)).toContainText("That is the game move");
  await page.getByRole("button", { name: "Try again" }).click();
  await dragPiece(page, "c7", "c8");
  await chooser.getByRole("button", { name: "Rook" }).click();
  await expect(status(page)).toContainText("Best move");
  await expect(square(page, "c8")).toHaveAccessibleName("c8, white rook");

  // The arrow keys step along the line, but not from within the choice.
  await page.keyboard.press("ArrowLeft");
  await expect(square(page, "c7")).toHaveAccessibleName("c7, white pawn");
  await dragPiece(page, "c7", "c8");
  await expect(chooser.getByRole("button", { name: "Queen" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(chooser.getByRole("button", { name: "Knight" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(square(page, "c8")).toHaveAccessibleName("c8, white knight");
  await expect(page.locator(":focus")).toHaveRole("gridcell");
});

test("en passant is an answer, with Black to move at move 40", async ({
  page,
}) => {
  await practiceOnlyMistake(
    page,
    `${SETUP("8/8/5k2/8/3Pp2K/8/8/8 b - d3 0 40")}
[Result "*"]

40... e3 41. Kg3 e2 42. Kf2 e1=Q+ 43. Kxe1 *`,
  );
  await expect(status(page)).toContainText("Move 40, Black to move");
  await clickSquares(page, "e4");
  await expect(square(page, "d3")).toHaveAccessibleName(
    "d3, empty, possible move",
  );
  await clickSquares(page, "d3");
  await expect(status(page)).toContainText("Best move");
  await expect(square(page, "d3")).toHaveAccessibleName("d3, black pawn");
  await expect(square(page, "d4")).toHaveAccessibleName("d4, empty");
});

test("castling is an answer when it wins a rook", async ({ page }) => {
  await practiceOnlyMistake(
    page,
    `${SETUP("3k4/8/8/8/8/8/1r4PP/R3K3 w Q - 0 20")}
[Result "*"]

20. Rd1+ Ke7 *`,
  );
  await dragPiece(page, "e1", "c1");
  await expect(status(page)).toContainText("Best move");
  await expect(square(page, "c1")).toHaveAccessibleName("c1, white king");
  await expect(square(page, "d1")).toHaveAccessibleName("d1, white rook");
});

for (const [from, to] of [
  ["a1", "a8"],
  ["b1", "b8"],
]) {
  test(`every mate in one counts, here from ${from}`, async ({ page }) => {
    await practiceOnlyMistake(
      page,
      `${SETUP("6k1/5ppp/8/8/4p1p1/5qPb/5P1P/RR4K1 w - - 0 30")}
[Result "0-1"]

30. Rd1 Qg2# 0-1`,
    );
    await dragPiece(page, from, to);
    await expect(status(page)).toContainText("Checkmate");
  });
}
