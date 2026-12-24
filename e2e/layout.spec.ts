import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { dragPiece, importPgn, LONG_PGN, pageErrors } from "./helpers";

const GAME = "Alice vs Bob";
/** Desktops, tablets, phones held both ways, and 200 percent zoom. */
const SIZES = [
  [1920, 1080],
  [1440, 900],
  [1366, 768],
  [1280, 720],
  [1200, 600],
  [1024, 768],
  [1024, 600],
  [844, 390],
  [768, 1024],
  [720, 450],
  [390, 844],
  [320, 568],
] as const;

async function openFromLibrary(page: Page, link: string): Promise<void> {
  await page.goto("/library");
  await page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: GAME }) })
    .getByRole("link", { name: link })
    .click();
}

const PAGES: readonly {
  name: string;
  open: (page: Page) => Promise<void>;
  /** Shown once the page has everything it is going to show. */
  ready: (page: Page) => ReturnType<Page["getByText"]>;
}[] = [
  {
    name: "home",
    open: async (page) => void (await page.goto("/")),
    ready: (page) => page.getByRole("heading", { name: "Recent games" }),
  },
  {
    name: "library",
    open: async (page) => void (await page.goto("/library")),
    ready: (page) => page.getByRole("link", { name: GAME }),
  },
  {
    name: "practice overview",
    open: async (page) => void (await page.goto("/practice")),
    ready: (page) => page.getByRole("link", { name: /^Practice your 2/ }),
  },
  {
    name: "practice",
    open: (page) => openFromLibrary(page, "Practice your 2 mistakes"),
    ready: (page) => page.getByText("Position 1 of 2"),
  },
  {
    name: "review",
    open: (page) => openFromLibrary(page, GAME),
    ready: (page) => page.getByText(/The engine did not run again\.$/),
  },
  {
    name: "settings",
    open: async (page) => void (await page.goto("/settings")),
    ready: (page) => page.getByRole("button", { name: /^Remove \d+ KB$/ }),
  },
];

for (const { name, open, ready } of PAGES) {
  test(`the ${name} page fits every screen`, async ({ page }) => {
    const errors = pageErrors(page);
    await open(page);
    await expect(ready(page)).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const tooWide = () =>
        page.evaluate(() =>
          document.documentElement.scrollWidth > innerWidth
            ? [...document.querySelectorAll("body *")]
                .filter((element) => {
                  const { right, width } = element.getBoundingClientRect();
                  return width > 0 && right > innerWidth + 1;
                })
                .map((element) => element.outerHTML.slice(0, 120))
                .slice(0, 5)
            : [],
        );
      await expect
        .poll(tooWide, { message: `${width} × ${height}`, timeout: 3_000 })
        .toEqual([]);
      // Parts that scroll on their own make a page that scrolls hard to use.
      const scrolling = await page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter(
            (element) =>
              /auto|scroll/.test(getComputedStyle(element).overflowY) &&
              element.scrollHeight > element.clientHeight + 1,
          )
          .map((element) => element.ariaLabel ?? element.className)
          .filter((name) => name !== "Move history"),
      );
      expect(scrolling, `${width} × ${height}`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}

// Production builds load stylesheets in another order than development does,
// and in another one again after a click on a link.
test("a review's title has its line to itself, however the page was reached", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFromLibrary(page, GAME);
  const title = page.getByRole("heading", { level: 1, name: GAME });
  await expect(title).toBeVisible();
  const width = async () => (await title.boundingBox())!.width;
  expect(await width()).toBeGreaterThan(280);
  await page.reload();
  await expect(title).toBeVisible();
  expect(await width()).toBeGreaterThan(280);
});

test("the library's filters keep clear of each other", async ({ page }) => {
  await page.goto("/library");
  const filters = page.getByRole("search", { name: "Find saved games" });
  await expect(filters).toBeVisible();
  for (const [width, height] of [...SIZES, [660, 900], [360, 740]] as const) {
    await page.setViewportSize({ width, height });
    const toggle = filters.getByRole("button", { name: "Filters" });
    if (
      (await toggle.isVisible()) &&
      (await toggle.getAttribute("aria-expanded")) === "false"
    ) {
      await toggle.click();
    }
    const problems = await filters.evaluate((form) => {
      const { left, right } = form.getBoundingClientRect();
      const controls = [...form.querySelectorAll("input, select, button")]
        .map((control) => ({
          name: control.closest("label")?.textContent?.slice(0, 12) ?? "button",
          box: control.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0);
      const outside = controls
        .filter(({ box }) => box.left < left - 1 || box.right > right + 1)
        .map(({ name }) => `${name} leaves the form`);
      const touching = controls.flatMap((one, index) =>
        controls
          .slice(index + 1)
          .filter(
            (other) =>
              one.box.left < other.box.right + 6 &&
              other.box.left < one.box.right + 6 &&
              one.box.top < other.box.bottom + 6 &&
              other.box.top < one.box.bottom + 6,
          )
          .map((other) => `${one.name} touches ${other.name}`),
      );
      return [...outside, ...touching];
    });
    expect(problems, `${width} × ${height}`).toEqual([]);
  }
});

test("the controls under the board fit the board, whatever its size", async ({
  page,
}) => {
  const checkRow = async (inRow: string, size: string) => {
    const row = page.getByRole("button", { name: inRow }).locator("..");
    const counter = row.locator("p");
    await expect(counter, size).toBeVisible();
    const geometry = await row.evaluate((element) => {
      const text = element.querySelector("p")!;
      const board = document
        .querySelector("[data-board-orientation]")!
        .getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {
        spill: element.scrollWidth - element.clientWidth,
        clipped: text.scrollWidth - text.clientWidth,
        outside: Math.max(board.left - box.left, box.right - board.right),
      };
    });
    expect(geometry.spill, size).toBeLessThanOrEqual(0);
    expect(geometry.clipped, size).toBeLessThanOrEqual(0);
    expect(geometry.outside, size).toBeLessThanOrEqual(1);
  };

  await openFromLibrary(page, GAME);
  await expect(page.getByText("Starting position / 34")).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await checkRow("Previous", `review at ${width} × ${height}`);
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await openFromLibrary(page, "Practice your 2 mistakes");
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(page.getByText("Before move 15")).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await checkRow("Previous", `practice at ${width} × ${height}`);
  }
});

test("on a desktop the board stays in sight beside the whole review", async ({
  page,
}) => {
  await openFromLibrary(page, GAME);
  const stack = page.locator("[data-board-stack]");
  const moves = page.getByRole("grid", { name: "Move history" });
  await expect(moves).toBeVisible();
  for (const [width, height] of [...SIZES, [1180, 746]] as const) {
    if (width < 1024) continue;
    await page.setViewportSize({ width, height });
    for (const place of ["start", "end"] as const) {
      await page.locator("[data-review-panel]").evaluate((panel, place) => {
        if (place === "start") scrollTo(0, 0);
        else panel.scrollIntoView({ block: "end" });
      }, place);
      await expect(stack, `${width} × ${height}, ${place}`).toBeInViewport({
        ratio: 0.99,
      });
    }
  }
  // Without scrolling, a window on a common screen shows most of the moves.
  for (const [width, height] of [
    [1920, 1080],
    [1920, 950],
    [1440, 900],
    [1366, 768],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    const size = `${width} × ${height}`;
    const { height: tall, y } = (await moves.boundingBox())!;
    expect(tall, size).toBeGreaterThan(height * 0.55);
    expect(y + tall, size).toBeLessThan(height);
  }
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("a mistake is solved by tapping, without scrolling", async ({
    page,
  }) => {
    await openFromLibrary(page, "Practice your 2 mistakes");
    const tap = async (square: string) => {
      const box = (await page
        .locator("[data-board-orientation]")
        .boundingBox())!;
      const column = 7 - "abcdefgh".indexOf(square[0]);
      const row = Number(square[1]) - 1;
      await page.touchscreen.tap(
        box.x + ((column + 0.5) * box.width) / 8,
        box.y + ((row + 0.5) * box.height) / 8,
      );
    };
    const status = page.getByRole("status");
    await expect(status).toContainText("Move 15, Black to move");
    await expect(status).toBeInViewport({ ratio: 1 });
    for (const name of ["Hint", "Show solution", "Skip"]) {
      await expect(page.getByRole("button", { name })).toBeInViewport({
        ratio: 1,
      });
    }
    await tap("g6");
    await tap("f4");
    await expect(status).toContainText("Best move");
    await expect(status).toBeInViewport({ ratio: 1 });
    const next = page.getByRole("button", { name: "Next position" });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.tap();
    await expect(status).toContainText("Move 17, Black to move");
    // Dragging a piece moves it instead of scrolling the page.
    await dragPiece(page, "d8", "f8");
    await expect(status).toContainText("Best move");
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test("the board stays in sight all the way through a long game", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await importPgn(page, LONG_PGN);
    const selected = page
      .getByRole("grid", { name: "Move history" })
      .locator("[aria-current]");
    const visit = async (button: "Next" | "Previous", ply: number) => {
      await page.getByRole("button", { name: button }).tap();
      await expect(selected).toHaveAttribute("data-ply", String(ply));
      const covered = await selected.evaluate((move) => {
        const list = move.closest('[role="grid"]')!;
        const names = list.firstElementChild!.getBoundingClientRect();
        const { bottom, top } = move.getBoundingClientRect();
        return (
          top < names.bottom - 1 ||
          bottom > list.getBoundingClientRect().bottom + 1
        );
      });
      expect(covered, `ply ${ply} in the list`).toBe(false);
      expect(await page.evaluate(() => scrollY), `ply ${ply}`).toBe(0);
    };
    for (let ply = 1; ply <= 30; ply += 1) await visit("Next", ply);
    for (let ply = 29; ply >= 1; ply -= 1) await visit("Previous", ply);
  });
});
