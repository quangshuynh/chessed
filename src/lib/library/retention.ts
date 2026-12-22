export interface LibraryLimits {
  /** Saved games are never removed automatically; imports stop instead. */
  maxGames: number;
  maxReviews: number;
  maxEvidenceBytes: number;
}

/**
 * Evidence for a long game measures about 100 KB, so both review limits meet
 * at roughly the same point and stay far below any current browser's quota.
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
}

/**
 * Chooses which stored evidence to drop so new evidence fits. Evidence can be
 * recomputed and games cannot, so only evidence is ever given up: the least
 * recently opened first, and never a favorite's.
 */
export function planEviction(input: {
  stored: readonly StoredEvidence[];
  incomingBytes: number;
  limits: Pick<LibraryLimits, "maxReviews" | "maxEvidenceBytes">;
  /** Extra room to free when the browser reports that it is full. */
  atLeastBytes?: number;
}): { fits: boolean; evict: string[] } {
  let count = input.stored.length + (input.incomingBytes > 0 ? 1 : 0);
  let bytes =
    input.incomingBytes +
    input.stored.reduce((total, evidence) => total + evidence.bytes, 0);
  let freed = 0;
  const satisfied = () =>
    count <= input.limits.maxReviews &&
    bytes <= input.limits.maxEvidenceBytes &&
    freed >= (input.atLeastBytes ?? 0);

  const evict: string[] = [];
  const candidates = input.stored
    .filter((evidence) => !evidence.favorite)
    .sort((left, right) => left.lastUsedAt.localeCompare(right.lastUsedAt));
  for (const candidate of candidates) {
    if (satisfied()) break;
    evict.push(candidate.key);
    count -= 1;
    bytes -= candidate.bytes;
    freed += candidate.bytes;
  }
  return satisfied() ? { fits: true, evict } : { fits: false, evict: [] };
}
