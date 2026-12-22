import { expect, test, type Page } from "@playwright/test";

import {
  LONG_PGN,
  MEDIUM_PGN,
  openReview,
  SHORT_PGN,
  SOAK_PGN,
  stockfishWorkerCount,
} from "./helpers";

test.skip(
  !process.env.CHESSED_PERF,
  "Run explicitly with npm run test:e2e:perf",
);

for (const [name, pgn, positions] of [
  ["short", SHORT_PGN, 5],
  ["medium", MEDIUM_PGN, 17],
  ["long", LONG_PGN, 31],
] as const) {
  test(`${name} depth-12 measurement`, async ({ page }) => {
    await openReview(page, pgn);
    const start = performance.now();
    await page.getByRole("button", { name: "Analyze Game" }).click();

    const interactionStart = performance.now();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(
      page.getByText(new RegExp(`Ply 1 \\/ ${positions - 1}`)),
    ).toBeVisible();
    const interactionMs = performance.now() - interactionStart;

    await expect(
      page.getByRole("button", { name: "Analyze Again" }),
    ).toBeVisible({
      timeout: 120_000,
    });
    const durationMs = performance.now() - start;
    await expect.poll(() => stockfishWorkerCount(page)).toBe(0);
    console.log(
      JSON.stringify({
        name,
        positions,
        depth: 12,
        durationMs: Math.round(durationMs),
        interactionMs: Math.round(interactionMs),
      }),
    );
  });
}

test("cancellation responsiveness measurement", async ({ page }) => {
  await openReview(page, LONG_PGN);
  await page.getByRole("button", { name: "Analyze Game" }).click();
  await expect.poll(() => stockfishWorkerCount(page)).toBe(1);
  const start = performance.now();
  await page.getByRole("button", { name: "Cancel analysis" }).click();
  await expect(page.getByText(/No partial review was kept/)).toBeVisible();
  await expect.poll(() => stockfishWorkerCount(page)).toBe(0);
  console.log(
    JSON.stringify({ cancellationMs: Math.round(performance.now() - start) }),
  );
});

interface Clock {
  /** The last click, or the start of this page. */
  started: number;
  /** When both accuracies were first on screen after that. */
  shown: number;
  longestTask: number;
}

type TimedWindow = typeof window & { __chessedClock: Clock };

/** Times reviews inside the page, frame by frame, where polling cannot blur it. */
async function installClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const clock = { started: 0, shown: 0, longestTask: 0 };
    Object.assign(window, { __chessedClock: clock });
    addEventListener(
      "click",
      () => {
        clock.started = performance.now();
        clock.shown = 0;
        clock.longestTask = 0;
      },
      true,
    );
    new PerformanceObserver((list) => {
      for (const { duration } of list.getEntries()) {
        clock.longestTask = Math.max(clock.longestTask, duration);
      }
    }).observe({ type: "longtask", buffered: true });
    const watch = () => {
      const values = [...document.querySelectorAll("[data-accuracy-color]")];
      const shown =
        values.length === 2 &&
        values.every(({ textContent }) => /\d/.test(textContent ?? ""));
      if (!shown) clock.shown = 0;
      else if (!clock.shown) clock.shown = performance.now();
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
}

async function untilReviewed(page: Page) {
  await page.waitForFunction(
    () => (window as TimedWindow).__chessedClock.shown > 0,
    undefined,
    { timeout: 120_000 },
  );
  // Long tasks are reported after they end.
  await page.waitForTimeout(150);
  const { longestTask, shown, started } = await page.evaluate(
    () => (window as TimedWindow).__chessedClock,
  );
  return { ms: shown - started, longestTask };
}

function summarize(runs: { ms: number; longestTask: number }[]) {
  const sorted = runs.map(({ ms }) => Math.round(ms)).sort((a, b) => a - b);
  return {
    runs: runs.length,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    rangeMs: [sorted[0], sorted[sorted.length - 1]],
    longestTaskMs: Math.round(
      Math.max(...runs.map(({ longestTask }) => longestTask)),
    ),
  };
}

for (const [name, pgn, positions, coldRuns] of [
  ["short", SHORT_PGN, 5, 3],
  ["medium", MEDIUM_PGN, 17, 3],
  ["long", LONG_PGN, 31, 3],
  ["world championship", SOAK_PGN, 82, 1],
] as const) {
  test(`${name} game: analyzing it against reopening it`, async ({ page }) => {
    await installClock(page);
    await openReview(page, pgn);
    const address = page.url();

    const cold = [];
    for (let run = 0; run < coldRuns; run += 1) {
      await page
        .getByRole("button", { name: /^Analyze (Game|Again)$/ })
        .click();
      cold.push(await untilReviewed(page));
      await expect(page.getByText("Saved on this device.")).toBeVisible();
      await expect.poll(() => stockfishWorkerCount(page)).toBe(0);
    }

    const reloaded = [];
    const fromLibrary = [];
    for (let run = 0; run < 10; run += 1) {
      await page.goto(address);
      reloaded.push(await untilReviewed(page));
      await page.getByRole("link", { name: "Library" }).click();
      await page
        .getByRole("list", { name: "Saved games" })
        .getByRole("link")
        .first()
        .click();
      fromLibrary.push(await untilReviewed(page));
      expect(await stockfishWorkerCount(page)).toBe(0);
    }
    console.log(
      JSON.stringify({
        name,
        positions,
        analyzed: summarize(cold),
        reloaded: summarize(reloaded),
        fromLibrary: summarize(fromLibrary),
      }),
    );
  });
}
