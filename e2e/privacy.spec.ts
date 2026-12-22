import { expect, test, type Request } from "@playwright/test";

import { analyze, importPgn, TWO_BLUNDERS_PGN } from "./helpers";

/** Names that cannot appear in a request by accident. */
const PGN = TWO_BLUNDERS_PGN.replace("Alice", "Zebulon Quackenbush").replace(
  "Bob",
  "Quenby Zuiderwijk",
);

test("a pasted game never leaves the browser", async ({ page }) => {
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));

  await importPgn(page, PGN);
  await analyze(page);
  await page.getByText("Saved on this device.").waitFor();
  await page.getByRole("link", { name: "Practice Black" }).first().click();
  await page.getByText(/^Position 1 of/).waitFor();
  await page.getByRole("textbox", { name: "Your move" }).fill("a6");
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("searchbox", { name: "Player" }).fill("Zebulon");
  await page.getByRole("link", { name: /^Zebulon Quackenbush vs/ }).click();
  await page.getByRole("button", { name: "Analyze Again" }).waitFor();

  // The engine and the pages themselves are requests, so there must be some.
  expect(requests.length).toBeGreaterThan(10);
  const { origin } = new URL(page.url());
  for (const request of requests) {
    const url = decodeURIComponent(request.url());
    expect(new URL(url).origin, url).toBe(origin);
    expect(request.method(), url).toBe("GET");
    expect(url).not.toMatch(/zebulon|quackenbush|quenby|zuiderwijk/i);
  }
});
