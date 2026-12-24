import { describe, expect, it } from "vitest";

import {
  analysisCacheKey,
  analysisProfileKey,
  CURRENT_ANALYSIS_PROFILE,
  isCurrentAnalysisKey,
  type AnalysisProfile,
} from "./analysis-profile";

const CONTENT = "78d8dd5c51b2d4945c54bc8c9b127858";

function changed(
  change: (profile: AnalysisProfile) => AnalysisProfile,
): string {
  return analysisProfileKey(change(structuredClone(CURRENT_ANALYSIS_PROFILE)));
}

describe("analysis cache identity", () => {
  it("combines the chess content with everything that shapes its evidence", () => {
    const key = analysisCacheKey(CONTENT);
    expect(key).toBe(
      `${CONTENT}.${analysisProfileKey(CURRENT_ANALYSIS_PROFILE)}`,
    );
    expect(analysisCacheKey(CONTENT)).toBe(key);
    expect(analysisCacheKey("0".repeat(32))).not.toBe(key);
  });

  it.each<[string, (profile: AnalysisProfile) => AnalysisProfile]>([
    [
      "engine version",
      (p) => ({ ...p, engine: { ...p.engine, version: "19" } }),
    ],
    [
      "engine build",
      (p) => ({ ...p, engine: { ...p.engine, wasmSha256: "0".repeat(64) } }),
    ],
    [
      "engine options",
      (p) => ({
        ...p,
        engine: {
          ...p.engine,
          options: { ...p.engine.options, hashMegabytes: 32 },
        },
      }),
    ],
    [
      "baseline depth",
      (p) => ({
        ...p,
        search: { ...p.search, baseline: { depth: 14, candidates: 1 } },
      }),
    ],
    [
      "enrichment breadth",
      (p) => ({
        ...p,
        search: { ...p.search, enrichment: { depth: 12, candidates: 2 } },
      }),
    ],
    [
      "confirmation depth",
      (p) => ({
        ...p,
        search: { ...p.search, confirmation: { depth: 18, candidates: 3 } },
      }),
    ],
    [
      "review methodology",
      (p) => ({ ...p, reviewMethodology: "chessed-review-v4" }),
    ],
    ["evidence schema", (p) => ({ ...p, evidenceSchema: 2 })],
  ])("invalidates saved evidence when the %s changes", (_name, change) => {
    expect(changed(change)).not.toBe(
      analysisProfileKey(CURRENT_ANALYSIS_PROFILE),
    );
  });

  it("does not depend on property order", () => {
    const { search, engine, ...rest } = CURRENT_ANALYSIS_PROFILE;
    expect(analysisProfileKey({ ...rest, engine, search })).toBe(
      analysisProfileKey(CURRENT_ANALYSIS_PROFILE),
    );
  });

  it("recognizes only the current key for one game's content", () => {
    expect(isCurrentAnalysisKey(CONTENT, analysisCacheKey(CONTENT))).toBe(true);
    expect(isCurrentAnalysisKey(CONTENT, `${CONTENT}.0123456789abcdef`)).toBe(
      false,
    );
    expect(
      isCurrentAnalysisKey("0".repeat(32), analysisCacheKey(CONTENT)),
    ).toBe(false);
  });
});
