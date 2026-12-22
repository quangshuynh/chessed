export interface LibraryLimits {
  /** Saved games are never removed automatically; imports stop instead. */
  maxGames: number;
  maxReviews: number;
  maxEvidenceBytes: number;
}

/**
 * Evidence for a long game measures about 100 KB, so 300 of them come to some
 * 30 MB. The byte limit is for libraries full of unusually long ones, and is
 * still far below any current browser's quota.
 */
export const LIBRARY_LIMITS: LibraryLimits = {
  maxGames: 1_000,
  maxReviews: 300,
  maxEvidenceBytes: 48 * 1024 * 1024,
};

export interface StoredEvidence {
  key: string;
  bytes: number;
  /** When a game using this evidence was last opened. */
  lastUsedAt: string;
  favorite: boolean;
  /** False once it comes from another engine setup than today's. */
  usable: boolean;
}

/**
 * Chooses which stored evidence to drop so new evidence fits. Evidence can be
 * recomputed and games cannot, so only evidence is ever given up: first what
 * nothing can be shown from, then the least recently opened.
 */
export function planEviction(input: {
  stored: readonly StoredEvidence[];
  incomingBytes: number;
  limits: Pick<LibraryLimits, "maxReviews" | "maxEvidenceBytes">;
}): { fits: boolean; evict: string[] } {
  let count = input.stored.length + 1;
  let bytes =
    input.incomingBytes +
    input.stored.reduce((total, evidence) => total + evidence.bytes, 0);
  const satisfied = () =>
    count <= input.limits.maxReviews && bytes <= input.limits.maxEvidenceBytes;

  const evict: string[] = [];
  const candidates = input.stored
    // A favorite keeps its review, but only for as long as it can be shown.
    .filter(({ favorite, usable }) => !usable || !favorite)
    .sort(
      (left, right) =>
        Number(left.usable) - Number(right.usable) ||
        left.lastUsedAt.localeCompare(right.lastUsedAt),
    );
  for (const candidate of candidates) {
    if (satisfied()) break;
    evict.push(candidate.key);
    count -= 1;
    bytes -= candidate.bytes;
  }
  return satisfied() ? { fits: true, evict } : { fits: false, evict: [] };
}
