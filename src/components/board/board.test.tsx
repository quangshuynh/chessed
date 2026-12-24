// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BoardMove } from "@/lib/chess/board-moves";

import { Board, type BoardProps } from "./board";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const PROMOTION = "8/P3k3/8/8/8/8/8/4K3 w - - 0 1";

beforeEach(() => {
  // jsdom has no layout, which the board library needs to animate pieces.
  window.matchMedia = vi.fn().mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(cleanup);

function renderBoard(props: Partial<BoardProps> = {}) {
  const onMove = vi.fn<(move: BoardMove) => void>();
  function Harness() {
    const [fen, setFen] = useState(props.fen ?? START);
    return (
      <Board
        id="test-board"
        orientation="white"
        {...props}
        fen={fen}
        onMove={(move) => {
          onMove(move);
          setFen(move.fen);
        }}
      />
    );
  }
  const view = render(<Harness />);
  const square = (name: string) =>
    view.container.querySelector<HTMLElement>(`[data-square="${name}"]`)!;
  return { ...view, onMove, square };
}

const cell = (name: RegExp) => screen.getByRole("gridcell", { name });
const press = (key: string) =>
  fireEvent.keyDown(document.activeElement!, { key });

describe("a board that only shows a position", () => {
  it("adds nothing to the tab order and describes itself in words", async () => {
    const { container } = render(
      <Board
        id="test-board"
        fen="4k3/8/8/8/8/8/8/4K3 w - - 0 1"
        orientation="white"
      />,
    );
    await act(async () => undefined);
    expect(container.querySelectorAll("[data-piece]")).toHaveLength(2);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
    expect(screen.queryByRole("grid")).toBeNull();
    expect(
      screen.getByText("White: king e1. Black: king e8. White to move."),
    ).toBeTruthy();
  });

  it("keeps new pieces out of the tab order too", async () => {
    const { container, rerender } = render(
      <Board id="test-board" fen={START} orientation="white" />,
    );
    rerender(
      <Board
        id="test-board"
        fen="8/P3k3/8/8/4N3/8/8/4K3 w - - 0 1"
        orientation="white"
      />,
    );
    await act(async () => undefined);
    expect(container.querySelectorAll("[data-piece]")).toHaveLength(4);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
  });
});

describe("a board that takes moves", () => {
  it("plays a move with two clicks", () => {
    const { onMove, square } = renderBoard();
    fireEvent.click(square("e2"));
    fireEvent.click(square("e4"));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0][0]).toMatchObject({ uci: "e2e4", san: "e4" });
  });

  it("ignores targets the rules do not allow", () => {
    const { onMove, square } = renderBoard();
    fireEvent.click(square("e2"));
    fireEvent.click(square("e5"));
    fireEvent.click(square("e4"));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("moves only the side whose turn it is", () => {
    const { onMove, square } = renderBoard();
    fireEvent.click(square("e7"));
    fireEvent.click(square("e5"));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("switches to another piece instead of cancelling", () => {
    const { onMove, square } = renderBoard();
    fireEvent.click(square("e2"));
    fireEvent.click(square("g1"));
    fireEvent.click(square("f3"));
    expect(onMove.mock.calls[0][0].san).toBe("Nf3");
  });

  it("does not carry a selection over to the next position", () => {
    const { onMove, square } = renderBoard({
      fen: "4k3/8/8/8/8/8/4R3/4K3 b - - 0 1",
    });
    fireEvent.click(square("e8"));
    fireEvent.click(square("d8"));
    expect(onMove).toHaveBeenCalledTimes(1);
    // White to move now; d8 holds a Black piece and nothing is selected.
    fireEvent.click(square("c8"));
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it("asks which piece to promote to", () => {
    const { onMove, square } = renderBoard({ fen: PROMOTION });
    fireEvent.click(square("a7"));
    fireEvent.click(square("a8"));
    expect(onMove).not.toHaveBeenCalled();
    const chooser = screen.getByRole("dialog", { name: "Promote to" });
    expect(document.activeElement).toBe(
      within(chooser).getByRole("button", { name: "Queen" }),
    );
    fireEvent.click(within(chooser).getByRole("button", { name: "Knight" }));
    expect(onMove.mock.calls[0][0].uci).toBe("a7a8n");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets a promotion be reconsidered", () => {
    const { onMove, square } = renderBoard({ fen: PROMOTION });
    fireEvent.click(square("a7"));
    fireEvent.click(square("a8"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onMove).not.toHaveBeenCalled();
  });

  it("keeps the keyboard within the pieces to promote to", () => {
    renderBoard({ fen: PROMOTION });
    act(() => cell(/^a7,/).focus());
    fireEvent.click(document.activeElement!);
    press("ArrowUp");
    fireEvent.click(document.activeElement!);
    const focused = () => document.activeElement!.getAttribute("aria-label");
    expect(focused()).toBe("Queen");

    const onPage = vi.fn((event: Event) => event.defaultPrevented);
    window.addEventListener("keydown", onPage);
    const names: (string | null)[] = [];
    for (const key of ["ArrowDown", "Tab", "ArrowRight", "Tab", "ArrowUp"]) {
      press(key);
      names.push(focused());
    }
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    window.removeEventListener("keydown", onPage);
    expect(names).toEqual(["Knight", "Rook", "Bishop", "Queen", "Bishop"]);
    expect(focused()).toBe("Rook");
    // Neither the browser nor the page may act on these keys as well.
    expect(onPage.mock.results.map(({ value }) => value as boolean)).toEqual(
      Array(6).fill(true),
    );

    press("Escape");
    expect(document.activeElement).toBe(cell(/^a8,/));
  });
});

describe("a board played with the keyboard", () => {
  it("is a single tab stop", async () => {
    const { container } = renderBoard();
    await act(async () => undefined);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(screen.getAllByRole("gridcell")).toHaveLength(64);
  });

  it("selects and plays with arrows and Enter", () => {
    const { onMove } = renderBoard();
    act(() => cell(/^e2,/).focus());
    fireEvent.click(document.activeElement!);
    expect(cell(/^e2,/).getAttribute("aria-selected")).toBe("true");
    expect(cell(/^e4, empty, possible move$/)).toBeTruthy();
    press("ArrowUp");
    press("ArrowUp");
    expect(document.activeElement).toBe(cell(/^e4,/));
    fireEvent.click(document.activeElement!);
    expect(onMove.mock.calls[0][0].uci).toBe("e2e4");
  });

  it("remembers its square while it takes no moves", () => {
    const onMove = vi.fn();
    const board = (props: Partial<BoardProps>) => (
      <Board id="test-board" fen={START} orientation="white" {...props} />
    );
    const { rerender } = render(board({ onMove }));
    act(() => cell(/^e2,/).focus());
    rerender(board({}));
    expect(screen.queryByRole("grid")).toBeNull();
    rerender(board({ onMove }));
    expect(cell(/^e2,/).tabIndex).toBe(0);
    expect(document.activeElement).toBe(cell(/^e2,/));
  });

  it("moves the way the board is turned", () => {
    renderBoard({ orientation: "black" });
    expect(screen.getAllByRole("gridcell")[0]).toBe(cell(/^h1,/));
    act(() => cell(/^e7,/).focus());
    press("ArrowDown");
    expect(document.activeElement).toBe(cell(/^e8,/));
    press("ArrowLeft");
    expect(document.activeElement).toBe(cell(/^f8,/));
  });

  it("stops at the edge of the board", () => {
    renderBoard();
    act(() => cell(/^a1,/).focus());
    press("ArrowLeft");
    press("ArrowDown");
    expect(document.activeElement).toBe(cell(/^a1,/));
  });

  it("does not hand its arrow keys to the page", () => {
    renderBoard();
    const onPage = vi.fn((event: Event) => event.defaultPrevented);
    window.addEventListener("keydown", onPage);
    act(() => cell(/^e2,/).focus());
    press("ArrowLeft");
    window.removeEventListener("keydown", onPage);
    expect(onPage).toHaveReturnedWith(true);
  });

  it("drops a selection with Escape", () => {
    const { onMove, square } = renderBoard();
    act(() => cell(/^e2,/).focus());
    fireEvent.click(document.activeElement!);
    press("Escape");
    expect(cell(/^e2,/).getAttribute("aria-selected")).toBe("false");
    fireEvent.click(square("e4"));
    expect(onMove).not.toHaveBeenCalled();
  });
});
