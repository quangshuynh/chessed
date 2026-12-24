import { applyUci } from "@/lib/chess/board-moves";
import { playLine, type LineMove } from "@/lib/chess/line";

/** All but `own` come from the evidence; `own` is whatever the player tries. */
export type LineId = "attempt" | "best" | "game" | "own";

export interface Exploration {
  startFen: string;
  /** UCI moves of every line, all from the same starting position. */
  lines: Readonly<Partial<Record<LineId, readonly string[]>>>;
  line: LineId;
  /** Moves played along the line; 0 is the starting position. */
  index: number;
}

/** Every move of the line on the board, including those still ahead. */
export function explorationMoves(state: Exploration): LineMove[] {
  return playLine(state.startFen, state.lines[state.line] ?? []);
}

export function explorationFen(state: Exploration): string {
  return state.index === 0
    ? state.startFen
    : explorationMoves(state)[state.index - 1].fen;
}

export function showLine(
  state: Exploration,
  line: LineId,
  index: number,
): Exploration {
  const length = playLine(state.startFen, state.lines[line] ?? []).length;
  return { ...state, line, index: Math.max(0, Math.min(index, length)) };
}

export function exploreLines(
  startFen: string,
  lines: Exploration["lines"],
  at: Pick<Exploration, "line" | "index">,
): Exploration {
  return showLine({ startFen, lines, ...at }, at.line, at.index);
}

export function stepAlong(state: Exploration, offset: number): Exploration {
  return showLine(state, state.line, state.index + offset);
}

/** Follows the line when its next move is played, and branches off otherwise. */
export function playMove(state: Exploration, uci: string): Exploration {
  if (!applyUci(explorationFen(state), uci)) return state;
  const moves = state.lines[state.line] ?? [];
  if (moves[state.index] === uci) return stepAlong(state, 1);
  const own = [...moves.slice(0, state.index), uci];
  return {
    ...state,
    lines: { ...state.lines, own },
    line: "own",
    index: own.length,
  };
}
