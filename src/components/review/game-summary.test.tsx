// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import { cp, mate, scriptedReview } from "@/test-support/review-fixtures";

import { ReviewPage } from "./review-page";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("react-chessboard", () => ({
  Chessboard: ({ options }: { options: { position: string } }) => (
    <div data-testid="board" data-position={options.position} />
  ),
}));

// Missing in jsdom, which has no layout to scroll.
Element.prototype.scrollIntoView = vi.fn();
afterEach(cleanup);

const MOVES = "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0";

/** Black allows mate with 3... Nf6; nothing else goes wrong. */
async function openReviewed(tags: string) {
  const pgn = `${tags}[Result "1-0"]\n\n${MOVES}`;
  const { game: parsed, review } = scriptedReview(pgn, [
    cp(30),
    cp(30),
    cp(20),
    cp(20),
    cp(10),
    [[cp(0), "g6 Qf3 Nf6"]],
    mate(1),
  ]);
  const library = new GameLibrary({ device: createMemoryStorage() });
  const { game } = await library.importGame({
    source: "manual-pgn",
    pgn,
    createdAt: "2026-10-04T12:00:00.000Z",
  });
  await library.saveReview({ gameId: game.id, parsed, review });
  render(
    <ReviewPage
      sessionId={game.id}
      library={library}
      sessionReader={() => undefined}
      analyzerFactory={vi.fn()}
      reviewRunner={vi.fn()}
      soundPlayer={vi.fn()}
    />,
  );
  return {
    parsed,
    summary: within(
      await screen.findByRole("region", { name: "Game summary" }),
    ),
  };
}
const position = () => screen.getByTestId("board").dataset.position;

describe("the game summary", () => {
  it("reports on both players, each under their own name", async () => {
    const { summary } = await openReviewed('[White "Alice"]\n[Black "Bob"]\n');
    const bob = within(
      summary.getByRole("region", { name: "Bob played Black" }),
    );
    expect(bob.getByText(/1 blunder\.$/)).toBeTruthy();
    expect(
      bob.getByRole("link", { name: "Practice Black's mistake" }),
    ).toBeTruthy();
    const alice = within(
      summary.getByRole("region", { name: "Alice played White" }),
    );
    expect(alice.getByText(/No mistakes or inaccuracies\.$/)).toBeTruthy();
    expect(alice.queryByRole("link")).toBeNull();
  });

  it("does not say a color twice when nobody is named", async () => {
    const { summary } = await openReviewed("");
    expect(summary.getByRole("region", { name: "White" })).toBeTruthy();
    expect(summary.getByRole("region", { name: "Black" })).toBeTruthy();
  });

  it("shows the position behind a key moment and behind a mistake", async () => {
    const { parsed, summary } = await openReviewed("");
    const moments = within(
      summary.getByRole("region", { name: "Key moments" }),
    );
    expect(position()).toBe(parsed.positions[0]);
    fireEvent.click(moments.getByRole("button", { name: /3\.\.\. Nf6/ }));
    expect(position()).toBe(parsed.positions[6]);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(position()).toBe(parsed.positions[5]);
    const black = within(summary.getByRole("region", { name: "Black" }));
    fireEvent.click(black.getByRole("button", { name: "3... Nf6" }));
    expect(position()).toBe(parsed.positions[6]);
  });
});
