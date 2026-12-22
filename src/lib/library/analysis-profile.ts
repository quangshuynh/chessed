import {
  ENGINE_BUILD,
  REVIEW_SEARCH_PLAN,
} from "@/lib/analysis/engine-profile";
import { REVIEW_METHODOLOGY_VERSION } from "@/lib/review/game-review";

import { sha256Hex } from "./sha256";

/**
 * Everything besides the chess itself that shapes saved engine evidence.
 *
 * The review methodology belongs here even though classifications are derived
 * on load: it decides which positions received the extra searches. Accuracy
 * does not, because it only reads evidence and is recomputed every time.
 */
export interface AnalysisProfile {
  /** Shape of the stored observations. */
  evidenceSchema: number;
  engine: {
    name: string;
    version: string;
    packageVersion: string;
    wasmSha256: string;
    options: { threads: number; hashMegabytes: number };
  };
  search: {
    version: string;
    baseline: SearchBudget;
    enrichment: SearchBudget;
    confirmation: SearchBudget;
    hash: string;
  };
  reviewMethodology: string;
}

interface SearchBudget {
  depth: number;
  candidates: number;
}

export const EVIDENCE_SCHEMA_VERSION = 1;

export const CURRENT_ANALYSIS_PROFILE: AnalysisProfile = {
  evidenceSchema: EVIDENCE_SCHEMA_VERSION,
  engine: ENGINE_BUILD,
  search: REVIEW_SEARCH_PLAN,
  reviewMethodology: REVIEW_METHODOLOGY_VERSION,
};

const PROFILE_KEY_LENGTH = 16;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
}

export function analysisProfileKey(profile: AnalysisProfile): string {
  return sha256Hex(canonicalJson(profile)).slice(0, PROFILE_KEY_LENGTH);
}

const CURRENT_PROFILE_KEY = analysisProfileKey(CURRENT_ANALYSIS_PROFILE);

/** Where evidence for this exact content and this exact Chessed build lives. */
export function analysisCacheKey(contentKey: string): string {
  return `${contentKey}.${CURRENT_PROFILE_KEY}`;
}

/** The game content that a key from any build of Chessed belongs to. */
export function contentOfAnalysisKey(analysisKey: string): string {
  return analysisKey.split(".", 1)[0];
}

export function isCurrentAnalysisKey(
  contentKey: string,
  analysisKey: string,
): boolean {
  return analysisKey === analysisCacheKey(contentKey);
}
