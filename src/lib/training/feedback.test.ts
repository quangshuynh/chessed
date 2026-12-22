import { describe, expect, it } from "vitest";

import type { EngineEvaluation } from "@/lib/review/interfaces";
import {
  cp,
  mate,
  scriptedReview,
  uciLine,
} from "@/test-support/review-fixtures";

import {
  describeHint,
  describeJudgement,
  describeSolution,
  describeTask,
} from "./feedback";
import type { AttemptJudgement } from "./judge-attempt";
import type { JudgedLine } from "./judged-line";
import { selectPracticePositions } from "./practice-positions";

const { review } = scriptedReview("1. e4 e5 2. Nf3 Nc6 3. h4 *", [
  cp(30),
  cp(30),
  cp(30),
  cp(30),
  [[cp(120), "Bc4 Bc5"]],
  cp(-60),
]);
const [position] = selectPracticePositions(review, "white");

const line = (
  san: string,
  evaluation: EngineEvaluation | null,
  extra: Partial<JudgedLine> = {},
): JudgedLine => {
  const lineUci = uciLine(position.move.fenBefore, san);
  return {
    moveUci: lineUci[0],
    evaluation,
    depth: 16,
    ending: null,
    lineUci,
    ...extra,
  };
};

function feedback(
  judgement: Partial<AttemptJudgement> & Pick<AttemptJudgement, "verdict">,
) {
  const { detail, headline, tone } = describeJudgement(position, {
    grade: null,
    basis: "check",
    depth: 16,
    cost: 0.1,
    attempt: line("a3 d5", cp(-20)),
    best: line("Bc4 Bc5", cp(120)),
    strongest: line("Bc4 Bc5", cp(120)),
    game: line("h4 d5", cp(-60)),
    ...judgement,
  });
  return [tone, headline, detail];
}

describe("practice feedback", () => {
  it("names the first choice", () => {
    expect(
      feedback({
        verdict: "solved",
        grade: "first-choice",
        attempt: line("Bc4 Bc5", cp(120)),
      }),
    ).toEqual(["success", "Best move", "Bc4 is the engine's first choice."]);
  });

  it("credits an alternative without calling it second best", () => {
    expect(
      feedback({
        verdict: "solved",
        grade: "equivalent",
        cost: 0.004,
        attempt: line("d4 exd4", cp(117)),
      }),
    ).toEqual([
      "success",
      "Just as good",
      "The engine rates d4 level with its first choice, Bc4.",
    ]);
    expect(
      feedback({
        verdict: "solved",
        grade: "strong-alternative",
        cost: 0.02,
        attempt: line("Nc3 Nf6", cp(90)),
      }),
    ).toEqual([
      "success",
      "Good move",
      "Nc3 costs very little against the engine's first choice, Bc4.",
    ]);
  });

  it("says when a deeper look prefers the answer to the review's choice", () => {
    expect(
      feedback({
        verdict: "solved",
        grade: "stronger",
        cost: 0,
        attempt: line("Nc3 Nf6", cp(150)),
        strongest: line("Nc3 Nf6", cp(150)),
      }),
    ).toEqual([
      "success",
      "Even better",
      "At depth 16 the engine prefers Nc3 to the review's first choice, Bc4.",
    ]);
  });

  it("does not pass a slower mate or a smaller win off as the best move", () => {
    expect(
      feedback({
        verdict: "solved",
        grade: "slower-mate",
        cost: 0,
        attempt: line("Nc3 Nf6", mate(3)),
        best: line("Bc4 Bc5", mate(2)),
        strongest: line("Bc4 Bc5", mate(2)),
      }),
    ).toEqual([
      "success",
      "Good move",
      "Nc3 forces mate in 3. The engine's first choice, Bc4, does it in 2.",
    ]);
    expect(
      feedback({
        verdict: "solved",
        grade: "still-winning",
        cost: 0.18,
        attempt: line("Nc3 Nf6", cp(420)),
        best: line("Bc4 Bc5", cp(900)),
        strongest: line("Bc4 Bc5", cp(900)),
      }),
    ).toEqual([
      "success",
      "Good move",
      "Nc3 keeps a winning position. The engine's first choice, Bc4, is stronger still.",
    ]);
  });

  it("does not give the solution away while there is more to find", () => {
    for (const verdict of ["improved", "repeated", "rejected"] as const) {
      expect(feedback({ verdict }).join(" ")).not.toContain("Bc4");
    }
  });

  it("explains a rejection with the engine's reply and what it costs", () => {
    expect(feedback({ verdict: "rejected" })).toEqual([
      "miss",
      "Not this one",
      "The engine answers a3 with d5 and gives -0.20, against +1.20 for the best move.",
    ]);
    expect(feedback({ verdict: "improved" })).toEqual([
      "partial",
      "Better, but not enough",
      "a3 improves on h4, but there is something stronger. The engine gives it -0.20, against +1.20 for the best move.",
    ]);
  });

  it("explains a rejection that walks into mate", () => {
    expect(
      feedback({ verdict: "rejected", attempt: line("a3 d5", mate(-3)) }),
    ).toEqual(["miss", "Not this one", "a3 allows a forced mate in 3."]);
  });

  it("explains a rejection that ends the game in a draw", () => {
    expect(
      feedback({
        verdict: "rejected",
        basis: "rules",
        attempt: line("a3", null, {
          ending: { reason: "stalemate", winner: null },
        }),
      }),
    ).toEqual([
      "miss",
      "Not this one",
      "a3 is stalemate, and there was more than a draw to play for.",
    ]);
    expect(
      feedback({
        verdict: "improved",
        basis: "rules",
        attempt: line("a3", null, {
          ending: { reason: "threefold-repetition", winner: null },
        }),
      }),
    ).toEqual([
      "partial",
      "Better, but not enough",
      "a3 repeats the position a third time, and there was more than a draw to play for.",
    ]);
  });

  it("says why a winning move is not enough when a short mate is there", () => {
    expect(
      feedback({
        verdict: "improved",
        attempt: line("a3 d5", cp(900)),
        strongest: line("Bc4 Bc5", mate(2)),
      }),
    ).toEqual([
      "partial",
      "Better, but not enough",
      "a3 improves on h4, but there is a forced mate here.",
    ]);
  });

  it("admits what the review alone cannot show", () => {
    expect(
      feedback({
        verdict: "rejected",
        basis: "review",
        cost: null,
        attempt: line("a3", null),
      }),
    ).toEqual([
      "miss",
      "Not this one",
      "The review ranked three moves above a3, and the third is already not enough.",
    ]);
    expect(
      feedback({
        verdict: "inconclusive",
        basis: "review",
        cost: null,
        attempt: line("a3", null),
      }),
    ).toEqual([
      "neutral",
      "This move could not be checked",
      "The engine is not available, and the saved review does not cover a3. This try does not count.",
    ]);
    expect(
      feedback({
        verdict: "inconclusive",
        basis: "review",
        cost: 0.04,
        attempt: line("a3", cp(60)),
      }),
    ).toEqual([
      "neutral",
      "This move could not be checked",
      "The engine is not available, and the saved review alone is too close to call on a3. This try does not count.",
    ]);
  });

  it("says why a position is withdrawn, without blaming the player", () => {
    const withdrawn = (best: EngineEvaluation, game: EngineEvaluation) => {
      const review = line("Bc4 Bc5", best);
      const played = line("h4 d5", game);
      return feedback({
        verdict: "disputed",
        best: review,
        strongest: review,
        game: played,
      });
    };
    const headline = ["neutral", "This position does not count"];
    expect(withdrawn(cp(40), cp(35))).toEqual([
      ...headline,
      "At depth 16, Bc4 is no real improvement on the game move, h4.",
    ]);
    expect(withdrawn(cp(-450), cp(-900))).toEqual([
      ...headline,
      "At depth 16 the engine considers White lost here even with the best move.",
    ]);
    expect(withdrawn(cp(900), cp(410))).toEqual([
      ...headline,
      "At depth 16 the game move, h4, still leaves White winning.",
    ]);
  });

  it("recognizes the game move and checkmate", () => {
    expect(
      feedback({ verdict: "repeated", attempt: line("h4 d5", cp(-60)) }),
    ).toEqual([
      "miss",
      "That is the game move",
      "h4 is what was played. There is something stronger.",
    ]);
    expect(
      feedback({
        verdict: "solved",
        grade: "checkmate",
        attempt: line("a3", null, {
          ending: { reason: "checkmate", winner: "white" },
        }),
      }),
    ).toEqual(["success", "Checkmate", "a3 ends the game."]);
  });
});

describe("words around an answer", () => {
  it("sets the task without naming the move or its cost", () => {
    expect(describeTask(position)).toEqual({
      tone: "neutral",
      headline: "Move 3, White to move",
      detail: "The move played here was a mistake. Find a stronger one.",
    });
    expect(describeTask({ ...position, kind: "miss" }).detail).toBe(
      "The move played here missed a chance. Find it.",
    );
  });

  it("points at the piece, not at the move", () => {
    expect(describeHint(position)).toBe("Try the bishop on f1.");
  });

  it("shows the solution next to what went wrong in the game", () => {
    expect(describeSolution(position)).toEqual({
      tone: "neutral",
      headline: "Bc4 was the move",
      detail:
        "In the game, h4 was played. This move changes the position from slightly better for the player to slightly worse for the player.",
    });
  });
});
