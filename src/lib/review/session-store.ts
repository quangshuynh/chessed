export type ReviewSource = "chesscom" | "manual-pgn";

export interface ReviewSessionSummary {
  id: string;
  requestedUsername?: string;
  white: string;
  black: string;
  whiteRating?: number;
  blackRating?: number;
  result?: string;
  playerColor?: "white" | "black";
  timeControl?: string;
  timeClass?: string;
  date?: string;
  url?: string;
}

export interface ReviewSessionPayload {
  source: ReviewSource;
  pgn: string;
  summary?: ReviewSessionSummary;
  createdAt: string;
}

const STORAGE_KEY = "chessed.review.sessions.v1";
const MAX_STORED_SESSIONS = 25;

/**
 * Keeps a game for as long as this tab lives, reloads included. Without room
 * for it, the game is open all the same; it just does not survive a reload.
 */
export function saveReviewSession(
  sessionId: string,
  payload: ReviewSessionPayload,
): void {
  writeReviewSessions({ ...readAllReviewSessions(), [sessionId]: payload });
}

export function forgetReviewSession(sessionId: string): void {
  const sessions = readAllReviewSessions();
  if (!(sessionId in sessions)) return;
  delete sessions[sessionId];
  writeReviewSessions(sessions);
}

function writeReviewSessions(
  sessions: Record<string, ReviewSessionPayload>,
): void {
  const sortedEntries = Object.entries(sessions)
    .sort(([, left], [, right]) =>
      right.createdAt.localeCompare(left.createdAt),
    )
    .slice(0, MAX_STORED_SESSIONS);
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(sortedEntries)),
    );
  } catch {
    // Full or switched off.
  }
}

export function clearReviewSessions(): void {
  window.sessionStorage.removeItem(STORAGE_KEY);
}

export function readReviewSession(
  sessionId: string,
): ReviewSessionPayload | undefined {
  return readAllReviewSessions()[sessionId];
}

function readAllReviewSessions(): Record<string, ReviewSessionPayload> {
  if (typeof window === "undefined") {
    return {};
  }

  const rawValue = window.sessionStorage.getItem(STORAGE_KEY);

  if (!rawValue) {
    return {};
  }

  try {
    return JSON.parse(rawValue) as Record<string, ReviewSessionPayload>;
  } catch {
    return {};
  }
}
