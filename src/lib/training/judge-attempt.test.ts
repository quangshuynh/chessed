import { describe, expect, it } from "vitest";

import type {
  EngineEvaluation,
  PositionAnalysis,
} from "@/lib/review/interfaces";
import {
  cp,
  mate,
  scriptedReview,
  uciLine,
  type ScriptedPosition,
} from "@/test-support/review-fixtures";

import {
  attemptCheckRequest,
  judgeFromCheck,
  judgeFromReview,
  judgeWithoutCheck,
} from "./judge-attempt";
import {
  selectPracticePositions,
  type PracticePosition,
} from "./practice-positions";

/** The only practice position of `side` in a short scripted game. */
function practice(input: {
  pgn: string;
  script: readonly ScriptedPosition[];
  side?: "white" | "black";
}): { position: PracticePosition; earlier: string[] } {
  const { game, review } = scriptedReview(input.pgn, input.script);
  const [position] = selectPracticePositions(review, input.side ?? "white");
  if (!position) throw new Error("The script has no practice position.");
  return { position, earlier: game.positions.slice(0, position.move.ply) };
}

const uci = (fen: string, san: string) => uciLine(fen, san)[0];

/** A finished check: `go searchmoves` ranked these lines, best first. */
function check(
  fen: string,
  lines: readonly (readonly [EngineEvaluation, string])[],
): PositionAnalysis {
  const candidates = lines.map(([evaluation, san], index) => ({
    rank: index + 1,
    moveUci: uci(fen, san),
    evaluation,
    principalVariationUci: uciLine(fen, san),
  }));
  return {
    fen,
    evaluation: candidates[0].evaluation,
    bestMoveUci: candidates[0].moveUci,
    principalVariationUci: candidates[0].principalVariationUci,
    candidates,
    limit: { requested: { kind: "depth", value: 16 }, achievedDepth: 16 },
    engine: { name: "Stockfish 18 Lite WASM", version: "18" },
  };
}

/** White missed 3.Bc4 (+120) with 3.h4 (-60); 3.d4 and 3.Nc3 were close. */
const OPENING = practice({
  pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
  script: [
    cp(30),
    cp(30),
    cp(30),
    cp(30),
    [
      [cp(120), "Bc4 Bc5"],
      [cp(112), "d4 exd4"],
      [cp(85), "Nc3 Nf6"],
    ],
    cp(-60),
  ],
});
const openingFen = OPENING.position.move.fenBefore;
const judgeOpening = (san: string) =>
  judgeFromReview({
    position: OPENING.position,
    attemptUci: uci(openingFen, san),
    earlierPositions: OPENING.earlier,
  });

describe("judging an answer from evidence the review already has", () => {
  it("accepts the engine's first choice", () => {
    expect(judgeOpening("Bc4")).toMatchObject({
      verdict: "solved",
      grade: "first-choice",
      basis: "review",
      cost: 0,
      depth: 12,
      attempt: { evaluation: cp(120) },
    });
  });

  it("accepts a different move the review rated as equal", () => {
    const judgement = judgeOpening("d4");
    expect(judgement).toMatchObject({
      verdict: "solved",
      grade: "equivalent",
      basis: "review",
      attempt: { evaluation: cp(112) },
      strongest: { evaluation: cp(120) },
    });
    expect(judgement!.cost).toBeGreaterThan(0);
    expect(judgement!.attempt.lineUci).toEqual(uciLine(openingFen, "d4 exd4"));
  });

  it("claims no deeper insight from the review's own ranking", () => {
    // The ranking and the headline number come from two searches of the review.
    const { position, earlier } = practice({
      pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
      script: [
        cp(30),
        cp(30),
        cp(30),
        cp(30),
        [
          [cp(60), "Bc4 Bc5"],
          [cp(80), "d4 exd4"],
        ],
        cp(-90),
      ],
    });
    expect(
      judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "d4"),
        earlierPositions: earlier,
      }),
    ).toMatchObject({ verdict: "solved", grade: "equivalent" });
  });

  it("recognizes the move that was played in the game", () => {
    expect(judgeOpening("h4")).toMatchObject({
      verdict: "repeated",
      grade: null,
      basis: "review",
      game: { evaluation: cp(-60) },
    });
  });

  it("asks for a check when the stored gap is too close to call", () => {
    // 35 centipawns below the best: neither clearly equal nor clearly worse.
    expect(judgeOpening("Nc3")).toBeNull();
  });

  it("asks for a check when the review never ranked the move", () => {
    expect(judgeOpening("a3")).toBeNull();
  });

  it.each([
    ["a little too much", [cp(120), cp(40)], cp(-60)],
    ["enough to win, or just short of it", [cp(900), cp(410)], cp(-60)],
    ["enough to win, or just short of it", [cp(900), cp(390)], cp(-60)],
  ])("asks for a check when it gave up %s", (_, [best, ranked], after) => {
    const { position, earlier } = practice({
      pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
      script: [
        cp(30),
        cp(30),
        cp(30),
        cp(30),
        [
          [best, "Bc4 Bc5"],
          [ranked, "d4 exd4"],
        ],
        after,
      ],
    });
    expect(
      judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "d4"),
        earlierPositions: earlier,
      }),
    ).toBeNull();
  });

  it("rejects a ranked move that is clearly worse, without an engine", () => {
    const { position, earlier } = practice({
      pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
      script: [
        cp(30),
        cp(30),
        cp(30),
        cp(30),
        [
          [cp(400), "Bc4 Bc5"],
          [cp(60), "d4 exd4"],
          [cp(50), "Nc3 Nf6"],
        ],
        cp(-60),
      ],
    });
    const judgement = judgeFromReview({
      position,
      attemptUci: uci(position.move.fenBefore, "d4"),
      earlierPositions: earlier,
    });
    expect(judgement).toMatchObject({ verdict: "improved", basis: "review" });
    expect(judgement!.cost).toBeGreaterThan(0.075);
  });
});

describe("judging an answer by the rules alone", () => {
  it("accepts any checkmate, whatever the engine preferred", () => {
    // Two mates in one; the review only names one of them.
    const { position, earlier } = practice({
      pgn: `[SetUp "1"]
[FEN "6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1"]

1. Kf1 *`,
      script: [[[mate(1), "Ra8#"]], cp(500)],
    });
    expect(
      judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "Rb8#"),
        earlierPositions: earlier,
      }),
    ).toMatchObject({
      verdict: "solved",
      grade: "checkmate",
      basis: "rules",
      depth: null,
      cost: 0,
      attempt: { ending: { reason: "checkmate", winner: "white" } },
    });
  });

  it("does not accept a stalemate when winning", () => {
    const { position, earlier } = practice({
      pgn: `[SetUp "1"]
[FEN "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1"]

1. Qf2 *`,
      script: [[[mate(1), "Qf8#"]], cp(300)],
    });
    expect(
      judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "Qf7"),
        earlierPositions: earlier,
      }),
    ).toMatchObject({
      verdict: "rejected",
      basis: "rules",
      attempt: { ending: { reason: "stalemate", winner: null } },
      cost: 0.5,
    });
  });

  it("accepts an immediate draw when that was the best to hope for", () => {
    // Taking the pawn leaves nothing to win with; ignoring it lets it queen.
    const { position, earlier } = practice({
      pgn: `[SetUp "1"]
[FEN "8/P7/8/8/3b4/8/8/4K1k1 b - - 0 1"]

1... Kg2 *`,
      side: "black",
      script: [[[cp(0), "Bxa7"]], cp(900)],
    });
    expect(
      judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "Bxa7"),
        earlierPositions: earlier,
      }),
    ).toMatchObject({
      verdict: "solved",
      grade: "first-choice",
      basis: "rules",
      attempt: { ending: { reason: "insufficient-material" } },
    });
  });

  it("sees a repetition only through the game's earlier positions", () => {
    const repeating = (best: EngineEvaluation) => {
      const { position, earlier } = practice({
        pgn: "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ne4 *",
        side: "black",
        script: [
          ...Array.from({ length: 7 }, () => cp(0)),
          [[best, "d5 d4"]],
          cp(250),
        ],
      });
      // 4...Ng8 brings back the starting position for the third time.
      const attemptUci = uci(position.move.fenBefore, "Ng8");
      return { position, attemptUci, earlierPositions: earlier };
    };
    expect(judgeFromReview(repeating(cp(-5)))).toMatchObject({
      verdict: "solved",
      grade: "equivalent",
      basis: "rules",
      attempt: { ending: { reason: "threefold-repetition" } },
    });
    expect(judgeFromReview(repeating(cp(-200)))).toMatchObject({
      verdict: "improved",
      basis: "rules",
    });
    expect(
      judgeFromReview({ ...repeating(cp(-5)), earlierPositions: [] }),
    ).toBeNull();
  });

  it("refuses an answer the rules do not allow", () => {
    expect(() =>
      judgeFromReview({
        position: OPENING.position,
        attemptUci: "e4e6",
        earlierPositions: OPENING.earlier,
      }),
    ).toThrow(RangeError);
  });
});

describe("judging an answer from a deeper check", () => {
  const judge = (
    lines: readonly (readonly [EngineEvaluation, string])[],
    attempt: string,
  ) =>
    judgeFromCheck({
      position: OPENING.position,
      attemptUci: uci(openingFen, attempt),
      analysis: check(openingFen, lines),
    });

  it("compares only the moves that matter, in one search", () => {
    expect(
      attemptCheckRequest(OPENING.position, uci(openingFen, "a3")),
    ).toEqual({
      fen: openingFen,
      limit: { kind: "depth", value: 16 },
      candidateCount: 3,
      searchMoves: [
        uci(openingFen, "Bc4"),
        uci(openingFen, "a3"),
        uci(openingFen, "h4"),
      ],
      independent: true,
    });
  });

  it("accepts a move that costs no more than a Good move may", () => {
    const judgement = judge(
      [
        [cp(120), "Bc4 Bc5"],
        [cp(85), "Nc3 Nf6"],
        [cp(-60), "h4 d5"],
      ],
      "Nc3",
    );
    expect(judgement).toMatchObject({
      verdict: "solved",
      grade: "strong-alternative",
      basis: "check",
      depth: 16,
    });
    expect(judgement!.cost).toBeLessThan(0.025);
  });

  it("credits a move the deeper check likes more than the first choice", () => {
    const against = (firstChoice: number) =>
      judge(
        [
          [cp(150), "Nc3 Nf6"],
          [cp(firstChoice), "Bc4 Bc5"],
          [cp(-60), "h4 d5"],
        ],
        "Nc3",
      );
    expect(against(110)).toMatchObject({
      verdict: "solved",
      grade: "stronger",
      cost: 0,
      best: { evaluation: cp(110) },
      strongest: { evaluation: cp(150) },
    });
    // Coming out a hair ahead is no reason to call it better.
    expect(against(146)).toMatchObject({ grade: "equivalent" });
  });

  it("accepts a move that keeps the game won, whatever the best one keeps", () => {
    const answer = (value: number) =>
      judge(
        [
          [cp(900), "Bc4 Bc5"],
          [cp(value), "a3 d5"],
          [cp(100), "h4 d5"],
        ],
        "a3",
      );
    expect(answer(400)).toMatchObject({
      verdict: "solved",
      grade: "still-winning",
    });
    expect(answer(400)!.cost).toBeGreaterThan(0.15);
    expect(answer(390)).toMatchObject({ verdict: "improved" });
  });

  it("separates a real improvement from a move that is still wrong", () => {
    const lines = (attempt: number) =>
      [
        [cp(300), "Bc4 Bc5"],
        [cp(attempt), "a3 d5"],
        [cp(-200), "h4 d5"],
      ] as const;
    expect(judge(lines(100), "a3")).toMatchObject({ verdict: "improved" });
    expect(judge(lines(-195), "a3")).toMatchObject({ verdict: "rejected" });
  });

  it("does not hold a player to a mistake the deeper check withdraws", () => {
    expect(
      judge(
        [
          [cp(40), "Bc4 Bc5"],
          [cp(35), "h4 d5"],
          [cp(-90), "a3 d5"],
        ],
        "a3",
      ),
    ).toMatchObject({ verdict: "disputed", grade: null });
  });

  it.each([
    ["the game move turns out best", cp(-450), cp(-148), cp(-460)],
    ["the position is lost with every move", cp(-430), cp(-900), cp(-440)],
    ["the best move is mated as well", mate(-9), mate(-3), mate(-9)],
    ["the game move still wins", cp(900), cp(410), cp(890)],
  ])(
    "withdraws the mistake, however good the answer, when %s",
    (_, best, game, attempt) => {
      const value = (evaluation: EngineEvaluation) =>
        evaluation.kind === "mate"
          ? evaluation.moves - 100_000
          : evaluation.value;
      const lines: [EngineEvaluation, string][] = [
        [best, "Bc4 Bc5"],
        [game, "h4 d5"],
        [attempt, "a3 d5"],
      ];
      expect(
        judge(
          lines.sort(([left], [right]) => value(right) - value(left)),
          "a3",
        ),
      ).toMatchObject({ verdict: "disputed", grade: null });
    },
  );

  it("keeps the exercise when the answer proves there was more to find", () => {
    // The review's own choice turned out bad, and the player found better.
    expect(
      judge(
        [
          [cp(27), "a3 d5"],
          [cp(-148), "h4 d5"],
          [cp(-452), "Bc4 Bc5"],
        ],
        "a3",
      ),
    ).toMatchObject({ verdict: "solved", grade: "stronger" });
  });

  it("never accepts being mated where that could be avoided", () => {
    expect(
      judge(
        [
          [cp(-380), "Bc4 Bc5"],
          [cp(-900), "h4 d5"],
          [mate(-6), "a3 d5"],
        ],
        "a3",
      ),
    ).toMatchObject({ verdict: "rejected" });
  });

  it.each(["Bc4 Bc5", "a3 d5", "h4 d5"])(
    "reaches no verdict from a check without %s",
    (missing) => {
      const complete: [EngineEvaluation, string][] = [
        [cp(120), "Bc4 Bc5"],
        [cp(20), "a3 d5"],
        [cp(-60), "h4 d5"],
      ];
      expect(
        judge(
          complete.filter(([, san]) => san !== missing),
          "a3",
        ),
      ).toBeNull();
    },
  );
});

describe("judging answers around forced mates", () => {
  const mating = (moves: number) =>
    practice({
      pgn: `[SetUp "1"]
[FEN "6k1/8/8/8/8/8/8/QR4K1 w - - 0 1"]

1. Qa7 *`,
      script: [[[mate(moves), "Qa8+ Kh7"]], cp(300)],
    });
  const judge = (moves: number, attempt: EngineEvaluation) => {
    const { position } = mating(moves);
    const fen = position.move.fenBefore;
    return judgeFromCheck({
      position,
      attemptUci: uci(fen, "Qa2+"),
      analysis: check(
        fen,
        attempt.kind === "mate" && attempt.moves < moves
          ? [
              [attempt, "Qa2+ Kh7"],
              [mate(moves), "Qa8+ Kh7"],
              [cp(300), "Qa7 Kh8"],
            ]
          : [
              [mate(moves), "Qa8+ Kh7"],
              [attempt, "Qa2+ Kh7"],
              [cp(300), "Qa7 Kh8"],
            ],
      ),
    })!;
  };

  it("accepts any forced mate and knows a slower one from a faster one", () => {
    const expected = { verdict: "solved", cost: 0 };
    expect(judge(2, mate(6))).toMatchObject({
      ...expected,
      grade: "slower-mate",
    });
    expect(judge(3, mate(3))).toMatchObject({
      ...expected,
      grade: "equivalent",
    });
    expect(judge(3, mate(2))).toMatchObject({ ...expected, grade: "stronger" });
  });

  it("wants the mate when it is short, however winning the alternative", () => {
    // +2500 costs almost nothing on the outcome scale.
    const judgement = judge(3, cp(2500));
    expect(judgement.cost).toBeLessThan(0.025);
    expect(judgement.verdict).toBe("improved");
  });

  it("accepts an equally decisive move when the mate is long", () => {
    expect(judge(9, cp(2500))).toMatchObject({ grade: "equivalent" });
    expect(judge(9, cp(500))).toMatchObject({ grade: "still-winning" });
    expect(judge(9, cp(350)).verdict).not.toBe("solved");
  });

  it("looks closer before it turns down a winning move that shows no mate", () => {
    const ranked = (evaluation: EngineEvaluation) => {
      const { earlier, position } = practice({
        pgn: `[SetUp "1"]
[FEN "6k1/8/8/8/8/8/8/QR4K1 w - - 0 1"]

1. Qa7 *`,
        script: [
          [
            [mate(2), "Qa8+ Kh7"],
            [evaluation, "Qa2+ Kh7"],
          ],
          cp(100),
        ],
      });
      return judgeFromReview({
        position,
        attemptUci: uci(position.move.fenBefore, "Qa2+"),
        earlierPositions: earlier,
      });
    };
    // A quick search may just have missed that this one mates as well.
    expect(ranked(cp(900))).toBeNull();
    expect(ranked(cp(110))).toMatchObject({ verdict: "rejected" });
  });

  it("judges Black by the same rules", () => {
    const { position } = practice({
      pgn: `[SetUp "1"]
[FEN "qr4k1/8/8/8/8/8/8/6K1 b - - 0 1"]

1... Qa2 *`,
      side: "black",
      script: [[[mate(-2), "Qa1+ Kh2"]], cp(-300)],
    });
    const fen = position.move.fenBefore;
    const verdict = (attempt: EngineEvaluation) =>
      judgeFromCheck({
        position,
        attemptUci: uci(fen, "Qa7+"),
        analysis: check(fen, [
          [mate(-2), "Qa1+ Kh2"],
          [attempt, "Qa7+ Kh1"],
          [cp(-300), "Qa2 Kh1"],
        ]),
      })!.verdict;
    expect(verdict(mate(-5))).toBe("solved");
    expect(verdict(cp(-2500))).toBe("improved");
    // Being mated is the worst outcome there is, not a big number.
    expect(verdict(mate(4))).toBe("rejected");
  });
});

describe("judging an answer when the engine cannot run", () => {
  const judge = (san: string) =>
    judgeWithoutCheck({
      position: OPENING.position,
      attemptUci: uci(openingFen, san),
    });

  it("applies the ordinary line to a move the review ranked", () => {
    expect(judge("Nc3")).toMatchObject({
      verdict: "solved",
      grade: "strong-alternative",
      basis: "review",
      depth: 12,
    });
  });

  it("leaves a close call open instead of ruling on shallow evidence", () => {
    const ranked = (second: number, third: number) => {
      const { position } = practice({
        pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
        script: [
          cp(30),
          cp(30),
          cp(30),
          cp(30),
          [
            [cp(120), "Bc4 Bc5"],
            [cp(second), "d4 exd4"],
            [cp(third), "Nc3 Nf6"],
          ],
          cp(-60),
        ],
      });
      return (san: string) =>
        judgeWithoutCheck({
          position,
          attemptUci: uci(position.move.fenBefore, san),
        }).verdict;
    };
    const close = ranked(50, 40);
    expect(close("d4")).toBe("inconclusive");
    // Whatever was not ranked is worse than 40, but by how much?
    expect(close("a3")).toBe("inconclusive");
    const clear = ranked(105, -15);
    expect(clear("d4")).toBe("solved");
    expect(clear("Nc3")).toBe("improved");
    expect(clear("a3")).toBe("rejected");
  });

  it("does not guess about a move it knows nothing about", () => {
    // The third-ranked move is still acceptable, so this one might be too.
    expect(judge("a3")).toMatchObject({
      verdict: "inconclusive",
      grade: null,
      cost: null,
      attempt: { evaluation: null },
    });
  });

  it("rejects an unranked move when even the third choice is not enough", () => {
    const { position } = practice({
      pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
      script: [
        cp(30),
        cp(30),
        cp(30),
        cp(30),
        [
          [cp(300), "Bc4 Bc5"],
          [cp(280), "d4 exd4"],
          [cp(100), "Nc3 Nf6"],
        ],
        cp(-60),
      ],
    });
    expect(
      judgeWithoutCheck({
        position,
        attemptUci: uci(position.move.fenBefore, "a3"),
      }),
    ).toMatchObject({
      verdict: "rejected",
      basis: "review",
      cost: null,
      attempt: { evaluation: null },
    });
  });

  it("needs three ranked moves to rule out the rest", () => {
    const { position } = practice({
      pgn: "1. e4 e5 2. Nf3 Nc6 3. h4 *",
      script: [
        cp(30),
        cp(30),
        cp(30),
        cp(30),
        [
          [cp(300), "Bc4 Bc5"],
          [cp(100), "d4 exd4"],
        ],
        cp(-60),
      ],
    });
    expect(
      judgeWithoutCheck({
        position,
        attemptUci: uci(position.move.fenBefore, "a3"),
      }).verdict,
    ).toBe("inconclusive");
  });
});
