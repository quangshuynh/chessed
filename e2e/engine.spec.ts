import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { test as base, expect } from "./fixtures";
import {
  analyze,
  importPgn,
  SHORT_PGN,
  SOAK_PGN,
  stockfishWorkerCount,
} from "./helpers";

const ENGINE = "public/stockfish/stockfish-18-lite-single.wasm";
const FAILURE =
  "Stockfish could not be loaded. Check your connection, then try again.";

interface Connection {
  /** How long the whole engine takes to arrive. */
  seconds: number;
  /** The share after which the connection breaks off. */
  breaksAt?: number;
}

const test = base.extend<{ connect: (as: Connection) => Promise<void> }>({
  // Playwright can delay a response but not slow it down, so the engine file
  // comes from a server that does.
  connect: async ({ page }, provide) => {
    const servers: Server[] = [];
    await provide(async ({ breaksAt = 1, seconds }) => {
      const file = await readFile(ENGINE);
      const steps = seconds * 20;
      const server = createServer(async (_, response) => {
        response.writeHead(200, {
          "Content-Type": "application/wasm",
          "Content-Length": file.length,
        });
        for (let step = 0; step < steps; step += 1) {
          if (step / steps >= breaksAt) return void response.destroy();
          const [from, to] = [step, step + 1].map((count) =>
            Math.floor((count / steps) * file.length),
          );
          response.write(file.subarray(from, to));
          await delay(50);
        }
        response.end();
      });
      servers.push(server);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      await page.route("**/*.wasm", (route) =>
        route.continue({ url: `http://127.0.0.1:${port}/` }),
      );
    });
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  },
});

test("shows how much of the engine has arrived, then analyzes", async ({
  connect,
  page,
}) => {
  await connect({ seconds: 3 });
  await importPgn(page, SHORT_PGN);
  await page.getByRole("button", { name: "Analyze Game" }).click();
  await expect(page.getByText(/^Loading Stockfish, [1-9]\d?%$/)).toBeVisible();
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  await expect(page.getByText(/Loading Stockfish/)).toHaveCount(0);
});

test("says at once when the connection breaks off, and starts over", async ({
  connect,
  page,
}) => {
  await connect({ seconds: 3, breaksAt: 0.5 });
  await importPgn(page, SHORT_PGN);
  await page.getByRole("button", { name: "Analyze Game" }).click();
  await expect(page.getByText(/^Loading Stockfish/)).toBeVisible();
  await expect(page.getByText(FAILURE)).toBeVisible({ timeout: 5_000 });
  expect(await stockfishWorkerCount(page)).toBe(0);

  await page.unroute("**/*.wasm");
  await page.getByRole("button", { name: "Analyze Again" }).click();
  await expect(page.getByText("Saved on this device.")).toBeVisible();
});

for (const files of ["*.js", "*.wasm"]) {
  test(`says at once when ${files} of the engine cannot be reached`, async ({
    page,
  }) => {
    await page.route(`**/stockfish/${files}`, (route) => route.abort());
    await importPgn(page, SHORT_PGN);
    await page.getByRole("button", { name: "Analyze Game" }).click();
    await expect(page.getByText(FAILURE)).toBeVisible({ timeout: 5_000 });
    expect(await stockfishWorkerCount(page)).toBe(0);
  });
}

test("never counts a move against the player that it could not check", async ({
  page,
}) => {
  // White has many good third moves, so the review cannot rule out the rest.
  await importPgn(page, "1. e4 e5 2. Nf3 Nc6 3. Nxe5 Nxe5 *");
  await analyze(page);
  await page.route("**/stockfish/*.wasm", (route) => route.abort());
  await page
    .getByRole("link", { name: "Practice White's mistake" })
    .first()
    .click();
  const verdict = page.getByRole("status");
  const input = page.getByRole("textbox", { name: "Your move" });
  await input.fill("Be2");
  await input.press("Enter");
  await expect(verdict).toContainText("This move could not be checked", {
    timeout: 5_000,
  });
  await expect(verdict).toContainText("This try does not count.");

  await page.unroute("**/stockfish/*.wasm");
  await page.getByRole("button", { name: "Try again" }).click();
  await input.fill("Be2");
  await input.press("Enter");
  await expect(verdict).toContainText("Better, but not enough");
});

test("stops an analysis when its page is left", async ({ page }) => {
  await importPgn(page, SOAK_PGN);
  await page.getByRole("button", { name: "Analyze Game" }).click();
  await expect.poll(() => stockfishWorkerCount(page)).toBe(1);
  await expect(page.getByText(/^Analyzing [1-9]/)).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Boris Spassky" });
  await expect(row.getByText("Not analyzed yet")).toBeVisible();
  expect(await stockfishWorkerCount(page)).toBe(0);
});
