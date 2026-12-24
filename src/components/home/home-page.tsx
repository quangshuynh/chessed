"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { LinkedBoard, MatchBoard } from "@/components/board/match-board";
import { plural } from "@/components/format";
import { GameList, GameRow } from "@/components/library/game-list";
import {
  describeSavingProblem,
  useBrowserLibrary,
  useLibraryListing,
  usePreferences,
} from "@/components/library/use-library";
import {
  NextExercise,
  NextPosition,
} from "@/components/practice/next-exercise";
import workspace from "@/components/workspace.module.css";
import { finalPosition } from "@/lib/chess/pgn";
import { getGameLibrary } from "@/lib/library/browser-library";
import type { GameLibrary, LibraryEntry } from "@/lib/library/game-library";
import {
  DEFAULT_LIBRARY_QUERY,
  filterLibrary,
  lastImportedPlayer,
  type PracticeScope,
} from "@/lib/library/library-query";
import { importForReview } from "@/lib/library/open-game";
import { practiceAgenda } from "@/lib/library/practice-agenda";
import type { SavedGame } from "@/lib/library/saved-game";
import {
  saveReviewSession,
  type ReviewSessionPayload,
} from "@/lib/review/session-store";

import { OfflineError } from "./describe-opening-problem";
import { ExampleExercise } from "./example-exercise";
import { FoundGamesList } from "./found-games-list";
import styles from "./home-page.module.css";
import { ChessComSearch, PgnImport } from "./import-games";
import {
  useFoundGames,
  type FoundGame,
  type FoundGames,
} from "./use-found-games";

const RECENT_GAMES = 5;

const reviewHref = (id: string) => `/review/${encodeURIComponent(id)}`;

/**
 * Leaving for another page without a connection ends at the browser's own
 * error page. A Chessed that runs on the reader's computer answers even then.
 */
async function isServerReachable(): Promise<boolean> {
  if (navigator.onLine) return true;
  return fetch("/icon.png", { method: "HEAD", cache: "no-store" }).then(
    () => true,
    () => false,
  );
}

/**
 * Where games come in. The board shows whatever is worth a look right now: the
 * next exercise, the game being pointed at, or an example on a first visit.
 */
export function HomePage({ library: provided }: { library?: GameLibrary }) {
  const router = useRouter();
  const library = useBrowserLibrary(provided, getGameLibrary);
  const listing = useLibraryListing(library);
  const preferences = usePreferences();
  const scope = { includeInaccuracies: preferences.practiceInaccuracies };
  const [found, setFound] = useFoundGames();
  const [pointed, setPointed] = useState<FoundGame | null>(null);
  const pageTitleRef = useRef<HTMLHeadingElement>(null);
  const listTitleRef = useRef<HTMLHeadingElement>(null);
  const askedRef = useRef(false);

  // The list comes and goes further down, so whoever asked is taken along.
  useEffect(() => {
    const title = found ? listTitleRef : pageTitleRef;
    if (askedRef.current) title.current?.focus();
    askedRef.current = false;
  }, [found]);

  const entries = listing?.entries ?? [];
  const savingProblem = listing && describeSavingProblem(listing, preferences);
  const suggestion = found?.username ?? lastImportedPlayer(entries) ?? "";

  function show(next: FoundGames | null) {
    askedRef.current = next !== found;
    setFound(next);
  }
  async function open(payload: ReviewSessionPayload) {
    if (!library) return;
    const id = await importForReview(payload, {
      library,
      saveSession: saveReviewSession,
    });
    if (!(await isServerReachable())) throw new OfflineError();
    router.push(reviewHref(id));
  }

  return (
    <main className={workspace.page}>
      <div className={workspace.layout}>
        <div className={workspace.header}>
          <div className={styles.start}>
            <header>
              <h1 ref={pageTitleRef} tabIndex={-1}>
                Review your chess games, then practice the moves you missed.
              </h1>
              <p>
                Stockfish runs in your browser. Saved games and reviews stay on
                this device.
              </p>
            </header>
            <ChessComSearch suggestion={suggestion} onFound={show} />
            <PgnImport onFound={show} onOpen={open} />
            {savingProblem && <p className="notice">{savingProblem}</p>}
            {found && (
              <FoundGamesList
                found={found}
                entries={entries}
                scope={scope}
                titleRef={listTitleRef}
                onPoint={setPointed}
                onOpen={open}
                onClose={() => show(null)}
              />
            )}
          </div>
        </div>
        {found ? (
          <PointedGame
            game={
              pointed && found.games.includes(pointed)
                ? pointed
                : found.games[0]
            }
          />
        ) : !listing ? (
          <section className={workspace.board} aria-hidden="true">
            <EmptyBoard />
          </section>
        ) : entries.length > 0 ? (
          <Returning entries={entries} scope={scope} />
        ) : (
          <ExampleExercise />
        )}
      </div>
    </main>
  );
}

/** Keeps the board's place while there is no position to show. */
function EmptyBoard() {
  return (
    <div className={`${workspace.stack} ${styles.empty}`}>
      <span />
      <span />
      <span />
    </div>
  );
}

function PointedGame({ game: { payload, preview } }: { game: FoundGame }) {
  const position = useMemo(() => finalPosition(payload.pgn), [payload]);
  return (
    <section
      className={`${workspace.board} ${styles.pointed}`}
      aria-label="Final position"
    >
      {position ? (
        <MatchBoard
          // Another game's pieces should not glide into place from this one.
          key={payload.pgn}
          id="pointed-game"
          game={preview}
          orientation={preview.playerColor ?? "white"}
          {...position}
        />
      ) : (
        <EmptyBoard />
      )}
    </section>
  );
}

function Returning({
  entries,
  scope,
}: {
  entries: readonly LibraryEntry[];
  scope: PracticeScope;
}) {
  const { next } = practiceAgenda(entries, scope);
  const recent = filterLibrary(entries, DEFAULT_LIBRARY_QUERY, scope);
  return (
    <>
      {next ? <NextPosition task={next} /> : <LastGame game={recent[0].game} />}
      <div className={`${workspace.side} ${styles.returning}`}>
        {next && <NextExercise task={next} scope={scope} linkClass="button" />}
        <section className={styles.recent}>
          <div className={styles.labels}>
            <h2>Recent games</h2>
            {entries.length > RECENT_GAMES && (
              <Link href="/library" className="text-link">
                All {plural(entries.length, "game")}
              </Link>
            )}
          </div>
          <GameList
            label="Recent games"
            entries={recent.slice(0, RECENT_GAMES)}
            size={RECENT_GAMES}
          >
            {(entry) => (
              <GameRow
                key={entry.game.id}
                entry={entry}
                side={entry.game.playerColor}
                scope={scope}
              />
            )}
          </GameList>
        </section>
      </div>
    </>
  );
}

function LastGame({ game }: { game: SavedGame }) {
  const position = useMemo(() => finalPosition(game.pgn), [game.pgn]);
  return (
    position && (
      <section className={workspace.board} aria-label="Last opened game">
        <LinkedBoard
          id="last-game"
          href={reviewHref(game.id)}
          game={game}
          orientation={game.playerColor ?? "white"}
          {...position}
        />
      </section>
    )
  );
}
