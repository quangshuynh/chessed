import { applyUci, type BoardMove } from "./board-moves";

export interface LineMove extends BoardMove {
  /** As on a scoresheet: `16. Bxf4`, then `gxf4`; `15... Nf4` to begin. */
  label: string;
}

/** Plays moves out from a position, up to the first one it does not allow. */
export function playLine(
  startFen: string,
  uciMoves: readonly string[],
): LineMove[] {
  const line: LineMove[] = [];
  let fen = startFen;
  for (const uci of uciMoves) {
    const move = applyUci(fen, uci);
    if (!move) break;
    const [, turn, , , , number] = fen.split(" ");
    const prefix =
      turn === "w" ? `${number}. ` : line.length === 0 ? `${number}... ` : "";
    line.push({ ...move, label: `${prefix}${move.san}` });
    fen = move.fen;
  }
  return line;
}
