// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearReviewSessions,
  forgetReviewSession,
  readReviewSession,
  saveReviewSession,
  type ReviewSessionPayload,
} from "./session-store";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const game = (pgn: string, minute = 0): ReviewSessionPayload => ({
  source: "manual-pgn",
  pgn,
  createdAt: new Date(Date.UTC(2026, 9, 5, 12, minute)).toISOString(),
});

describe("games that only this tab remembers", () => {
  it("keeps them apart, and forgets one or all", () => {
    saveReviewSession("a", game("1. e4"));
    saveReviewSession("b", game("1. d4"));
    expect(readReviewSession("a")).toEqual(game("1. e4"));
    forgetReviewSession("a");
    expect(readReviewSession("a")).toBeUndefined();
    expect(readReviewSession("b")).toEqual(game("1. d4"));
    clearReviewSessions();
    expect(readReviewSession("b")).toBeUndefined();
    expect(window.sessionStorage).toHaveLength(0);
  });

  it("keeps the most recent ones", () => {
    for (let minute = 0; minute < 26; minute += 1) {
      saveReviewSession(`game-${minute}`, game("1. e4", minute));
    }
    expect(readReviewSession("game-0")).toBeUndefined();
    expect(readReviewSession("game-1")).toBeTruthy();
    expect(readReviewSession("game-25")).toBeTruthy();
  });

  it("starts over after damage", () => {
    window.sessionStorage.setItem("chessed.review.sessions.v1", "{not json");
    expect(readReviewSession("a")).toBeUndefined();
    saveReviewSession("a", game("1. e4"));
    expect(readReviewSession("a")).toBeTruthy();
  });

  it("does without session storage that is full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    saveReviewSession("a", game("1. e4"));
    expect(readReviewSession("a")).toBeUndefined();
  });
});
