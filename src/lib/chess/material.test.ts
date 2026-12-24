import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";

import { materialBalance, projectMaterial } from "@/lib/chess/material";

describe("material evidence", () => {
  it("uses conventional non-king values and replays a legal sacrifice line", () => {
    const fen = "4k3/8/6p1/8/8/8/8/3QK3 w - - 0 1";
    expect(materialBalance(fen, "w")).toBe(8);
    expect(projectMaterial(fen, ["d1h5", "g6h5"], "w")).toMatchObject({
      initialBalance: 8,
      minimumBalance: -1,
      finalBalance: -1,
      exposure: 9,
      sustainedLoss: 9,
      firstMove: { capture: false, promotion: false },
    });
  });

  it("rejects malformed and illegal PV evidence", () => {
    expect(projectMaterial(new Chess().fen(), ["bad"], "w")).toBeNull();
    expect(projectMaterial(new Chess().fen(), ["e2e5"], "w")).toBeNull();
  });

  it.each([
    [
      "captures by both sides",
      new Chess().fen(),
      "e4 d5 exd5 Qxd5 Nc3 Qxg2 Bxg2 Nf6 Bxb7",
    ],
    [
      "a promotion that captures nothing",
      "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
      "Kd2 Kd7 a8=Q Kd6",
    ],
    [
      "a capture that underpromotes",
      "1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1",
      "Kd2 Kf7 axb8=N Kf6",
    ],
    [
      "en passant after a double step",
      "4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1",
      "e4 dxe3 Kd1 Kd7",
    ],
    [
      "castling out of an exchange",
      "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
      "Rxa8+ Kd7 O-O Rxa8",
    ],
    [
      "an en passant square no double step left behind",
      "4k3/8/8/3P4/8/8/8/4K3 w - e6 0 1",
      "Kd2 Kd7 Kd3",
    ],
  ])("agrees with a recount after every ply on %s", (_name, fen, moves) => {
    const chess = new Chess(fen);
    const positions = [chess.fen()];
    const line = moves.split(" ").map((san) => {
      const { lan } = chess.move(san);
      positions.push(chess.fen());
      return lan;
    });
    for (const color of ["w", "b"] as const) {
      const balances = positions.map((position) =>
        materialBalance(position, color),
      );
      expect(projectMaterial(fen, line, color)).toMatchObject({
        initialBalance: balances[0],
        minimumBalance: Math.min(...balances),
        finalBalance: balances.at(-1),
        firstMove: { materialGain: balances[1] - balances[0] },
      });
    }
  });
});
