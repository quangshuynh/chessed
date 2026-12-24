import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import packageLock from "../../../package-lock.json";

import {
  ENGINE_BUILD,
  ENGINE_FILES,
  REVIEW_SEARCH_PLAN,
  WORKER_URL,
} from "./engine-profile";

const publicFile = (url: string) =>
  readFileSync(path.join(process.cwd(), "public", url));

describe("engine profile", () => {
  // Saved analyses are reused only for the engine that produced them. Swapping
  // the vendored files without updating the profile would silently serve old
  // evidence as if the new engine had produced it.
  it("describes the engine files Chessed actually ships", () => {
    const wasm = publicFile(ENGINE_FILES.wasm);
    expect(createHash("sha256").update(wasm).digest("hex")).toBe(
      ENGINE_BUILD.wasmSha256,
    );
  });

  it("starts those files, and tells them where the engine lies", () => {
    const [starter, engine] = WORKER_URL.split("#");
    expect(publicFile(starter).toString()).toContain(
      `importScripts("${ENGINE_FILES.loader}")`,
    );
    expect(decodeURIComponent(engine)).toBe(ENGINE_FILES.wasm);
  });

  it("names the installed stockfish package release", () => {
    expect(packageLock.packages["node_modules/stockfish"].version).toBe(
      ENGINE_BUILD.packageVersion,
    );
  });

  it("documents the three search budgets a review may spend", () => {
    expect(REVIEW_SEARCH_PLAN).toMatchObject({
      baseline: { depth: 12, candidates: 1 },
      enrichment: { depth: 12, candidates: 3 },
      confirmation: { depth: 16, candidates: 3 },
    });
  });
});
