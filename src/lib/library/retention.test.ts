import { describe, expect, it } from "vitest";

import { planEviction, type StoredEvidence } from "./retention";

const LIMITS = { maxReviews: 3, maxEvidenceBytes: 1_000 };

const evidence = (
  key: string,
  day: number,
  extra: Partial<StoredEvidence> = {},
): StoredEvidence => ({
  key,
  bytes: 100,
  lastUsedAt: `2026-10-${String(day).padStart(2, "0")}T00:00:00.000Z`,
  favorite: false,
  usable: true,
  ...extra,
});

describe("evidence retention", () => {
  it("removes nothing while there is room", () => {
    expect(
      planEviction({
        stored: [evidence("a", 1), evidence("b", 2)],
        incomingBytes: 100,
        limits: LIMITS,
      }),
    ).toEqual({ fits: true, evict: [] });
  });

  it("makes room by removing the least recently opened review", () => {
    expect(
      planEviction({
        stored: [evidence("new", 9), evidence("old", 1), evidence("mid", 5)],
        incomingBytes: 100,
        limits: LIMITS,
      }),
    ).toEqual({ fits: true, evict: ["old"] });
  });

  it("frees enough bytes even when the count is fine", () => {
    expect(
      planEviction({
        stored: [
          evidence("a", 1, { bytes: 300 }),
          evidence("b", 2, { bytes: 600 }),
        ],
        incomingBytes: 500,
        limits: LIMITS,
      }),
    ).toEqual({ fits: true, evict: ["a", "b"] });
  });

  it("never removes a favorite to make room", () => {
    expect(
      planEviction({
        stored: [
          evidence("favorite", 1, { favorite: true }),
          evidence("b", 2),
          evidence("c", 3),
        ],
        incomingBytes: 100,
        limits: LIMITS,
      }),
    ).toEqual({ fits: true, evict: ["b"] });
  });

  it("starts with evidence that nothing can be shown from any more", () => {
    expect(
      planEviction({
        stored: [
          evidence("oldest", 1),
          evidence("outdated", 8, { usable: false }),
          evidence("outdated-favorite", 9, { usable: false, favorite: true }),
        ],
        incomingBytes: 900,
        limits: LIMITS,
      }),
    ).toEqual({ fits: true, evict: ["outdated", "outdated-favorite"] });
  });

  it("removes nothing when even that would not be enough", () => {
    expect(
      planEviction({
        stored: [
          evidence("a", 1, { favorite: true, bytes: 900 }),
          evidence("b", 2),
        ],
        incomingBytes: 500,
        limits: LIMITS,
      }),
    ).toEqual({ fits: false, evict: [] });
    expect(
      planEviction({ stored: [], incomingBytes: 1_001, limits: LIMITS }),
    ).toEqual({ fits: false, evict: [] });
  });

  it("frees a requested amount when the browser itself is full", () => {
    expect(
      planEviction({
        stored: [evidence("a", 1), evidence("b", 2), evidence("c", 3)],
        incomingBytes: 0,
        limits: LIMITS,
        atLeastBytes: 150,
      }),
    ).toEqual({ fits: true, evict: ["a", "b"] });
  });
});
