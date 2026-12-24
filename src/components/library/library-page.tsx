"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { plural } from "@/components/format";
import { gameName } from "@/components/game-text";
import { PageWait, UnreachableLibrary } from "@/components/page-message";
import { useFocusHandover } from "@/components/use-focus-handover";
import { getGameLibrary } from "@/lib/library/browser-library";
import type { GameLibrary, LibraryListing } from "@/lib/library/game-library";
import {
  DEFAULT_LIBRARY_QUERY,
  countFilters,
  countWithoutSide,
  filterLibrary,
  perspectiveOf,
} from "@/lib/library/library-query";
import type { SavedGame } from "@/lib/library/saved-game";

import { FavoriteButton } from "./favorite-button";
import { gameOpener, GameList, GameRow } from "./game-list";
import { LibraryFilters, LibrarySort } from "./library-filters";
import styles from "./library-page.module.css";
import { removeGame, removeUnreadable } from "./remove-game";
import {
  describeSavingProblem,
  outOfReach,
  useBrowserLibrary,
  useLibraryListing,
  usePreferences,
} from "./use-library";
import { useLibraryQuery } from "./use-library-query";

/** Enough to browse, few enough to stay quick with a full library. */
const ROWS_PER_PART = 50;

interface Removal {
  game: SavedGame;
  /** Where the game was listed, which is where the reader was. */
  index: number;
  undo: () => Promise<void>;
}

export function LibraryPage({ library: provided }: { library?: GameLibrary }) {
  const library = useBrowserLibrary(provided, getGameLibrary);
  const listing = useLibraryListing(library);
  if (!library || !listing) {
    return <PageWait>Opening your library…</PageWait>;
  }
  const problem = outOfReach(listing);
  if (problem) return <UnreachableLibrary problem={problem} />;
  return <Library library={library} listing={listing} />;
}

function Library({
  library,
  listing,
}: {
  library: GameLibrary;
  listing: LibraryListing;
}) {
  const { entries, unreadable } = listing;
  const preferences = usePreferences();
  const scope = { includeInaccuracies: preferences.practiceInaccuracies };
  const savingProblem = describeSavingProblem(listing, preferences);
  const [query, setQuery] = useLibraryQuery();
  /** Everything that can still be undone, the latest last. */
  const [removals, setRemovals] = useState<readonly Removal[]>([]);
  const latest = removals.at(-1);
  const [failure, setFailure] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);

  // The button that removed a game goes with it, and this is what comes next.
  const undoableRef = useRef(0);
  useEffect(() => {
    if (removals.length > undoableRef.current) {
      undoRef.current?.focus({ preventScroll: true });
    }
    undoableRef.current = removals.length;
  }, [removals]);

  /** A restored game that focus should return to once it is back. */
  const restoredRef = useRef<string | null>(null);
  useEffect(() => {
    const id = restoredRef.current;
    if (!entries.some(({ game }) => game.id === id)) return;
    restoredRef.current = null;
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const index = rows.findIndex(({ dataset }) => dataset.gameId === id);
    // The filters may leave it out.
    if (index >= 0) gameOpener(listRef.current, index)?.focus();
  }, [entries]);

  // Any other control that is done here leaves the reader at the results.
  const resultsRef = useRef<HTMLDivElement>(null);
  const handover = useFocusHandover(() => resultsRef.current);

  async function change(work: () => Promise<unknown>, problem: string) {
    setFailure(null);
    await work().catch(() => setFailure(problem));
  }
  const found = filterLibrary(entries, query, scope);
  const withoutSide = countWithoutSide(entries, query, scope);
  const remove = (game: SavedGame) =>
    change(
      async () => {
        const index = found.findIndex((entry) => entry.game.id === game.id);
        const undo = await removeGame(library, game);
        if (undo) setRemovals((all) => [...all, { game, index, undo }]);
      },
      `${gameName(game)} could not be removed. Try again.`,
    );
  const restore = (removal: Removal) =>
    change(
      async () => {
        restoredRef.current = removal.game.id;
        await removal.undo();
        setRemovals((all) => all.filter((other) => other !== removal));
      },
      `${gameName(removal.game)} could not be brought back. Try again.`,
    );
  function dismiss({ index }: Removal) {
    const place = gameOpener(listRef.current, index) ?? resultsRef.current;
    place?.focus({ preventScroll: true });
    setRemovals([]);
  }

  const total = plural(entries.length, "game");

  const notices = (
    <>
      {savingProblem && <p className="notice">{savingProblem}</p>}
      {unreadable.length > 0 && (
        <div className={`notice ${styles.damaged}`}>
          <p>
            {unreadable.length === 1
              ? "1 saved game is damaged and cannot be opened."
              : `${unreadable.length} saved games are damaged and cannot be opened.`}
          </p>
          <button
            type="button"
            className="button button-small"
            onClick={() =>
              void change(
                () => removeUnreadable(library, unreadable),
                "The damaged games could not be removed. Try again.",
              )
            }
          >
            {unreadable.length === 1 ? "Remove it" : "Remove them"}
          </button>
        </div>
      )}
      {failure && (
        <p className="notice" data-tone="error" role="alert">
          {failure}
        </p>
      )}
    </>
  );
  const undo = latest && (
    <UndoBar
      name={gameName(latest.game)}
      undoRef={undoRef}
      onUndo={() => void restore(latest)}
      onDismiss={() => dismiss(latest)}
    />
  );

  if (entries.length === 0) {
    return (
      <main className={styles.page} {...handover}>
        <div ref={resultsRef} tabIndex={-1}>
          <h1>No games yet</h1>
          <p>
            Every game you open is kept here with its review and your practice
            results, on this device only.
          </p>
        </div>
        {notices}
        <p>
          <Link href="/" className="button button-primary">
            Open a game
          </Link>
        </p>
        {undo}
      </main>
    );
  }
  return (
    <main className={styles.page} {...handover}>
      <header className={styles.title}>
        <h1>Library</h1>
        <Link href="/" className="button">
          Open a game
        </Link>
      </header>
      {notices}
      <LibraryFilters query={query} onChange={setQuery} />
      <div className={styles.toolbar}>
        <div ref={resultsRef} role="status" tabIndex={-1}>
          {found.length === entries.length
            ? total
            : `${found.length} of ${total}`}
        </div>
        {countFilters(query) > 0 && (
          <button
            type="button"
            className="text-link"
            onClick={() =>
              setQuery({ ...DEFAULT_LIBRARY_QUERY, sort: query.sort })
            }
          >
            Clear filters
          </button>
        )}
        <LibrarySort query={query} onChange={setQuery} />
      </div>
      {withoutSide > 0 && (
        <p className={styles.remark}>
          {plural(withoutSide, "game")} {withoutSide === 1 ? "is" : "are"} left
          out because Chessed does not know which player you mean. Type a name,
          or choose your side in the game’s review.
        </p>
      )}
      {found.length > 0 ? (
        <GameList
          label="Saved games"
          entries={found}
          size={ROWS_PER_PART}
          columnNames
          listRef={listRef}
        >
          {(entry) => {
            const { game } = entry;
            const name = gameName(game);
            return (
              <GameRow
                key={game.id}
                entry={entry}
                side={perspectiveOf(game, query.player)}
                scope={scope}
                controls={
                  <>
                    <FavoriteButton
                      favorite={game.favorite}
                      gameName={name}
                      onChange={(favorite) =>
                        void change(
                          () => library.setFavorite(game.id, favorite),
                          `${name} could not be changed. Try again.`,
                        )
                      }
                    />
                    <button
                      type="button"
                      className={`button button-quiet ${styles.icon}`}
                      aria-label={`Remove ${name}`}
                      title="Remove from the library"
                      onClick={() => void remove(game)}
                    >
                      <Cross />
                    </button>
                  </>
                }
              />
            );
          }}
        </GameList>
      ) : (
        <p className={styles.nothing}>No saved game matches these filters.</p>
      )}
      <p className={styles.storage}>
        Games are stored on this device only.{" "}
        <Link href="/settings" className="text-link">
          Manage storage
        </Link>
      </p>
      {undo}
    </main>
  );
}

function Cross() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function UndoBar({
  name,
  undoRef,
  onUndo,
  onDismiss,
}: {
  name: string;
  undoRef: RefObject<HTMLButtonElement | null>;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const nameId = useId();
  return (
    <div className={styles.undo}>
      <p id={nameId}>Removed {name}.</p>
      <button
        ref={undoRef}
        type="button"
        className="button"
        aria-describedby={nameId}
        onClick={onUndo}
      >
        Undo
      </button>
      <button
        type="button"
        className={`button button-quiet ${styles.icon}`}
        aria-label="Dismiss"
        title="Dismiss"
        onClick={onDismiss}
      >
        <Cross />
      </button>
    </div>
  );
}
