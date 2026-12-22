import { Chess } from "chess.js";

import type { ParsedReviewGame } from "@/lib/chess/types";

import { sha256Hex } from "./sha256";

/**
 * Stable identities for saved games.
 *
 * Two questions need different answers, so they get different keys. "Have I
 * already imported this game?" depends on who played it and when; "can this
 * engine evidence be reused?" depends only on the chess. These values are a
 * persistence contract: changing them orphans existing libraries.
 */
const GAME_IDENTITY_VERSION = "chessed-game-v1";
const CONTENT_IDENTITY_VERSION = "chessed-content-v1";
/** Chessed parses and analyzes standard chess only; PGN import enforces it. */
const VARIANT = "standard";
/** 128 bits: far beyond accidental collision, short enough for a URL. */
const IDENTITY_HEX_LENGTH = 32;

/** Tags that tell apart games with identical moves and no published link. */
const DISTINGUISHING_TAGS = [
  "White",
  "Black",
  "Date",
  "UTCDate",
  "Time",
  "UTCTime",
  "Round",
  "Event",
  "Site",
] as const;

/** Lichess pages that happen to share the eight-character shape of a game id. */
const LICHESS_PAGES = new Set([
  "analysis",
  "features",
  "insights",
  "practice",
  "streamer",
  "timeline",
  "training",
]);

export interface GameIdentity {
  /** Identifies one game in the library and in `/review/<id>` links. */
  id: string;
  /** Identifies the variant, starting position, and complete move sequence. */
  contentKey: string;
  /** Normalized id on the site that published the game, when recognized. */
  externalId: string | null;
}

function digest(parts: readonly unknown[]): string {
  return sha256Hex(JSON.stringify(parts)).slice(0, IDENTITY_HEX_LENGTH);
}

function parseHttpUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** A link that is safe to render; anything but http(s) is dropped. */
export function safeExternalUrl(value: string | undefined): string | null {
  return parseHttpUrl(value)?.href ?? null;
}

/** One id per published game, however its link happens to be spelled. */
export function externalGameId(value: string | undefined): string | null {
  const url = parseHttpUrl(value);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "chess.com") {
    const match =
      /^\/game\/(live|daily)\/(\d+)\/?$/.exec(url.pathname) ??
      /^\/(live|daily)\/game\/(\d+)\/?$/.exec(url.pathname);
    return match ? `chess.com:${match[1]}:${match[2]}` : null;
  }
  if (host === "lichess.org") {
    // Eight characters name the game; four more name one player's view of it.
    const match =
      /^\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?$/.exec(
        url.pathname,
      );
    return match && !LICHESS_PAGES.has(match[1])
      ? `lichess.org:${match[1]}`
      : null;
  }
  return null;
}

/** The published game a PGN belongs to, by its import link or its own tags. */
export function publishedGameId(
  tags: Record<string, string>,
  externalUrl: string | undefined,
): string | null {
  return (
    externalGameId(externalUrl) ??
    externalGameId(tags.Link) ??
    externalGameId(tags.Site)
  );
}

function normalizedTag(value: string | undefined): string {
  const text = (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return /^[?.\-*]*$/.test(text) ? "" : text;
}

export function identifyGame(input: {
  game: ParsedReviewGame;
  /** The publishing site's link when the import supplied one directly. */
  externalUrl?: string;
}): GameIdentity {
  const { headers, moves, startingFen } = input.game;
  const contentKey = digest([
    CONTENT_IDENTITY_VERSION,
    VARIANT,
    new Chess(startingFen).fen(),
    moves.map((move) => move.uci).join(" "),
  ]);
  const externalId = publishedGameId(headers, input.externalUrl);
  return {
    id: digest([
      GAME_IDENTITY_VERSION,
      contentKey,
      externalId
        ? ["link", externalId]
        : [
            "tags",
            ...DISTINGUISHING_TAGS.map((tag) => normalizedTag(headers[tag])),
          ],
    ]),
    contentKey,
    externalId,
  };
}
