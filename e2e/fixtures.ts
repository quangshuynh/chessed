import { test as base, type BrowserContext } from "@playwright/test";

import {
  analyze,
  importPgn,
  OPERA_PGN,
  openImportedReview,
  TWO_BLUNDERS_PGN,
} from "./helpers";

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/**
 * Starts every test with the same two saved games, both reviewed by the real
 * engine once: Bob's game with two blunders, and the Opera Game.
 */
export const test = base.extend<object, { analyzedLibrary: StorageState }>({
  analyzedLibrary: [
    async ({ browser }, provide, workerInfo) => {
      const context = await browser.newContext({
        baseURL: workerInfo.project.use.baseURL,
      });
      const page = await context.newPage();
      await importPgn(page, OPERA_PGN);
      await analyze(page);
      await page.getByText("Saved on this device.").waitFor();
      await openImportedReview(page, "Bob", { pgn: TWO_BLUNDERS_PGN });
      await analyze(page);
      await page.getByText("Saved on this device.").waitFor();
      const state = await context.storageState({ indexedDB: true });
      await context.close();
      await provide(state);
    },
    { scope: "worker", timeout: 120_000 },
  ],
  storageState: ({ analyzedLibrary }, provide) => provide(analyzedLibrary),
});

export { expect } from "@playwright/test";
