import { describe, expect, it } from "vitest";

import { cp, scriptedReview } from "@/test-support/review-fixtures";

import type { AttemptJudgement, AttemptVerdict } from "./judge-attempt";
import { selectPracticePositions } from "./practice-positions";
import {
  practiceReducer,
  sessionOutcomes,
  startPractice,
  summarizePractice,
  type PracticeAction,
  type PracticeSession,
} from "./practice-session";

/** White blunders on moves 2, 3, and 4 of this scripted game. */
const { review } = scriptedReview("1. e4 e5 2. h3 h6 3. a3 a6 4. g3 g6 *", [
  cp(30),
  cp(30),
  [[cp(200), "Nf3 Nc6"]],
  [[cp(-100), "d5 exd5"]],
  [[cp(200), "Nf3 Nc6"]],
  [[cp(-100), "d5 exd5"]],
  [[cp(200), "Nf3 Nc6"]],
  [[cp(-100), "d5 exd5"]],
  cp(20),
]);
const POSITIONS = selectPracticePositions(review, "white");

function judged(verdict: AttemptVerdict): AttemptJudgement {
  const line = {
    moveUci: "g1f3",
    evaluation: cp(0),
    depth: 16,
    ending: null,
    lineUci: [],
  };
  return {
    verdict,
    grade: verdict === "solved" ? "equivalent" : null,
    basis: "check",
    depth: 16,
    cost: 0,
    attempt: line,
    best: line,
    strongest: line,
    game: line,
  };
}

const run = (session: PracticeSession, ...actions: PracticeAction[]) =>
  actions.reduce(practiceReducer, session);

/** Plays one answer and has it judged. */
const answer = (
  session: PracticeSession,
  verdict: AttemptVerdict,
  uci = "g1f3",
) =>
  run(
    session,
    { type: "attempt", uci },
    { type: "judged", index: session.index, uci, judgement: judged(verdict) },
  );

const fresh = () => startPractice(POSITIONS);

describe("practice session", () => {
  it("has the three positions the fixture was built for", () => {
    expect(POSITIONS.map(({ move }) => move.ply)).toEqual([3, 5, 7]);
  });

  it("credits a first answer in full", () => {
    const session = answer(fresh(), "solved");
    expect(session).toMatchObject({ step: "answered", index: 0 });
    expect(session.results[0]).toEqual({ status: "solved", attempts: 1 });
  });

  it("notes when it took more than one try", () => {
    const wrong = answer(fresh(), "rejected");
    expect(wrong.results[0]).toBeNull();
    const again = run(wrong, { type: "retry" });
    expect(again).toMatchObject({
      step: "attempting",
      attemptUci: null,
      judgement: null,
    });
    expect(answer(again, "solved").results[0]).toEqual({
      status: "assisted",
      attempts: 2,
    });
  });

  it("lets the player try another move without asking to retry first", () => {
    const session = answer(answer(fresh(), "improved"), "solved", "b1c3");
    expect(session.results[0]).toEqual({ status: "assisted", attempts: 2 });
  });

  it("notes when a hint was used", () => {
    const hinted = run(fresh(), { type: "hint" });
    expect(hinted.hinted).toBe(true);
    expect(answer(hinted, "solved").results[0]).toEqual({
      status: "assisted",
      attempts: 1,
    });
  });

  it("gives no hint once a move has been made", () => {
    const checking = run(fresh(), { type: "attempt", uci: "g1f3" });
    expect(run(checking, { type: "hint" })).toEqual(checking);
    const wrong = answer(fresh(), "rejected");
    expect(run(wrong, { type: "hint" })).toEqual(wrong);
  });

  it("does not count an answer nobody could judge", () => {
    const session = answer(fresh(), "inconclusive");
    expect(session.results[0]).toBeNull();
    expect(
      answer(run(session, { type: "retry" }), "solved").results[0],
    ).toEqual({ status: "solved", attempts: 1 });
  });

  it("sets a withdrawn mistake aside without judging the player", () => {
    const session = answer(fresh(), "disputed");
    expect(session.results[0]).toEqual({ status: "disputed", attempts: 0 });
    expect(run(session, { type: "next" }).index).toBe(1);
  });

  it("withdraws a position before anybody has to solve it", () => {
    const withdraw = (session: PracticeSession, index = 0) =>
      run(session, {
        type: "withdrawn",
        index,
        judgement: judged("disputed"),
      });
    const done = {
      step: "answered",
      attemptUci: null,
      judgement: { verdict: "disputed" },
    };
    expect(withdraw(fresh())).toMatchObject(done);
    expect(withdraw(fresh()).results[0]).toEqual({
      status: "disputed",
      attempts: 0,
    });
    // Also while an answer is being checked, or after one that fell short.
    const checking = run(fresh(), { type: "attempt", uci: "g1f3" });
    expect(withdraw(checking)).toMatchObject(done);
    expect(withdraw(answer(fresh(), "rejected"))).toMatchObject(done);
    // Not once the player is done with it, and never for another position.
    const solved = answer(fresh(), "solved");
    expect(withdraw(solved)).toEqual(solved);
    expect(withdraw(fresh(), 1)).toEqual(fresh());
  });

  it("reveals the solution once and keeps that on record", () => {
    const revealed = run(answer(fresh(), "rejected"), { type: "reveal" });
    expect(revealed).toMatchObject({ step: "revealed", index: 0 });
    expect(revealed.results[0]).toEqual({ status: "revealed", attempts: 1 });
    // Playing the shown move afterwards does not turn it into a success.
    expect(answer(revealed, "solved")).toEqual(revealed);
  });

  it("does not take back a success when the solution is viewed", () => {
    const solved = answer(fresh(), "solved");
    expect(run(solved, { type: "reveal" })).toEqual(solved);
  });

  it("moves on only once a position is finished", () => {
    expect(run(fresh(), { type: "next" }).index).toBe(0);
    expect(run(answer(fresh(), "rejected"), { type: "next" }).index).toBe(0);
    const second = run(answer(fresh(), "solved"), { type: "next" });
    expect(second).toMatchObject({
      index: 1,
      step: "attempting",
      wrongAttempts: 0,
      hinted: false,
      attemptUci: null,
      judgement: null,
    });
  });

  it("skips ahead, even while an answer is being checked", () => {
    const checking = run(fresh(), { type: "attempt", uci: "g1f3" });
    const skipped = run(checking, { type: "skip" });
    expect(skipped).toMatchObject({ index: 1, step: "attempting" });
    expect(skipped.results[0]).toEqual({ status: "skipped", attempts: 0 });
  });

  it("ignores a verdict that arrives too late", () => {
    const late: PracticeAction = {
      type: "judged",
      index: 0,
      uci: "g1f3",
      judgement: judged("solved"),
    };
    const moved = run(
      fresh(),
      { type: "attempt", uci: "g1f3" },
      { type: "skip" },
    );
    expect(run(moved, late)).toEqual(moved);
    const other = run(
      fresh(),
      { type: "attempt", uci: "g1f3" },
      { type: "take-back" },
      { type: "attempt", uci: "b1c3" },
    );
    expect(run(other, late)).toEqual(other);
  });

  it("takes an answer back while it is being checked", () => {
    const session = run(
      fresh(),
      { type: "attempt", uci: "g1f3" },
      { type: "take-back" },
    );
    expect(session).toEqual(fresh());
  });

  it("judges the second move when it replaces one still being checked", () => {
    const replaced = run(
      fresh(),
      { type: "attempt", uci: "g1f3" },
      { type: "attempt", uci: "b1c3" },
    );
    expect(replaced).toMatchObject({ step: "checking", attemptUci: "b1c3" });
    const late: PracticeAction = {
      type: "judged",
      index: 0,
      uci: "g1f3",
      judgement: judged("rejected"),
    };
    expect(run(replaced, late)).toEqual(replaced);
    const solved = run(replaced, {
      ...late,
      uci: "b1c3",
      judgement: judged("solved"),
    });
    expect(solved.results[0]).toEqual({ status: "solved", attempts: 1 });
  });

  it("finishes after the last position and sums up honestly", () => {
    let session = run(answer(fresh(), "solved"), { type: "next" });
    session = run(session, { type: "skip" });
    session = run(session, { type: "hint" });
    session = run(answer(session, "solved"), { type: "next" });
    expect(session.step).toBe("finished");
    expect(summarizePractice(session)).toEqual({
      total: 3,
      solved: 1,
      assisted: 1,
      revealed: 0,
      skipped: 1,
      disputed: 0,
      unsolvedPlies: [5],
    });
    expect(run(session, { type: "next" })).toEqual(session);
    expect(run(session, { type: "attempt", uci: "g1f3" })).toEqual(session);
  });

  it("has nothing to do without positions", () => {
    expect(startPractice([]).step).toBe("finished");
  });

  it("saves outcomes by game move, including withdrawn mistakes", () => {
    expect(sessionOutcomes(fresh())).toEqual({});
    let session = run(answer(fresh(), "disputed"), { type: "next" });
    session = run(session, { type: "reveal" });
    expect(sessionOutcomes(session)).toEqual({
      3: { status: "disputed", attempts: 0 },
      5: { status: "revealed", attempts: 0 },
    });
  });
});
