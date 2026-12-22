"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";

import { plural } from "@/components/format";
import { GameRibbon } from "@/components/game-ribbon";
import { gameFacts } from "@/components/game-text";
import { GameList, GameRow } from "@/components/library/game-list";
import {
  useBrowserLibrary,
  useLibraryListing,
  usePreferences,
} from "@/components/library/use-library";
import { PageMessage, UnreachableLibrary } from "@/components/page-message";
import workspace from "@/components/workspace.module.css";
import { getGameLibrary } from "@/lib/library/browser-library";
import type { GameLibrary, LibraryEntry } from "@/lib/library/game-library";
import {
  currentSummary,
  practicePlies,
  practiceProgress,
  type PracticeScope,
} from "@/lib/library/library-query";
import {
  practiceAgenda,
  practiceSides,
  taskPosition,
  type PracticeAgenda,
  type PracticeTask,
} from "@/lib/library/practice-agenda";
import { updatePreferences } from "@/lib/settings/preferences";

import { PracticeBoard } from "./practice-board";
import { practiceHref, PracticeLink, practiceTitle } from "./practice-link";
import { practiceMarks } from "./practice-marks";
import styles from "./practice.module.css";

const ROWS_PER_PART = 10;

/** Where practice from every saved game comes together. */
export function PracticeOverview({
  library: provided,
}: {
  library?: GameLibrary;
}) {
  const library = useBrowserLibrary(provided, getGameLibrary);
  const state = useLibraryListing(library);
  const { practiceInaccuracies } = usePreferences();
  if (state.status === "loading") {
    return <PageMessage>Looking for mistakes to practice…</PageMessage>;
  }
  if (state.status === "failed") return <UnreachableLibrary />;

  const { entries } = state.listing;
  const scope = { includeInaccuracies: practiceInaccuracies };
  const agenda = practiceAgenda(entries, scope);
  return agenda.next ? (
    <Waiting agenda={agenda} next={agenda.next} scope={scope} />
  ) : (
    <NothingWaiting entries={entries} agenda={agenda} scope={scope} />
  );
}

function Waiting({
  agenda: { remaining, solved, waiting },
  next,
  scope,
}: {
  agenda: PracticeAgenda;
  next: PracticeTask;
  scope: PracticeScope;
}) {
  const { entry, ply, side } = next;
  const { game, practice } = entry;
  const position = useMemo(() => taskPosition(next), [next]);
  return (
    <main className={workspace.page}>
      <div className={workspace.layout}>
        <header className={workspace.header}>
          <div>
            <h1>Practice</h1>
            <p>
              {plural(remaining, "mistake")} left to solve in{" "}
              {plural(waiting.length, "game")}.
            </p>
          </div>
        </header>
        {position && (
          <section className={workspace.board} aria-label="Next position">
            <div className={styles.preview}>
              <PracticeBoard game={game} orientation={side} {...position} />
              {/* For whoever reaches for a piece; the button says the same. */}
              <Link
                href={practiceHref(game.id, side)}
                aria-hidden="true"
                tabIndex={-1}
              />
            </div>
          </section>
        )}
        <div className={`${workspace.side} ${styles.panel}`}>
          <section className={styles.lead}>
            <h2>{practiceTitle(game, side)}</h2>
            <p>{gameFacts(game)}</p>
            <GameRibbon
              trace={currentSummary(game)?.evaluationTrace ?? []}
              marks={practiceMarks(
                practicePlies(game, side, scope) ?? [],
                practice[side]?.outcomes,
                ply,
              )}
            />
            <div className={styles.actions}>
              {practiceSides(game).map((color) => {
                const progress = practiceProgress(entry, color, scope);
                return (
                  progress && (
                    <PracticeLink
                      key={color}
                      game={game}
                      side={color}
                      progress={progress}
                      className={
                        color === side ? "button button-primary" : "button"
                      }
                    />
                  )
                );
              })}
            </div>
          </section>
          <Games
            title="More games to practice"
            entries={waiting.slice(1)}
            scope={scope}
          />
          <Games title="Solved" entries={solved} scope={scope} />
        </div>
      </div>
    </main>
  );
}

function Games({
  title,
  entries,
  scope,
}: {
  title: string;
  entries: readonly LibraryEntry[];
  scope: PracticeScope;
}) {
  return (
    entries.length > 0 && (
      <section className={styles.games}>
        <h2>{title}</h2>
        <GameList label={title} entries={entries} size={ROWS_PER_PART}>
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
    )
  );
}

function NothingWaiting({
  entries,
  agenda: { solved },
  scope,
}: {
  entries: readonly LibraryEntry[];
  agenda: PracticeAgenda;
  scope: PracticeScope;
}) {
  const page = (heading: string, text: string, actions: ReactNode) => (
    <main className={styles.page}>
      <h1>{heading}</h1>
      <p>{text}</p>
      <div className={styles.actions}>{actions}</div>
      <Games title="Solved" entries={solved} scope={scope} />
    </main>
  );
  const choose = (
    <Link href="/library" className="button button-primary">
      Choose a game
    </Link>
  );

  if (entries.length === 0) {
    return page(
      "Practice the moves you missed",
      "Open one of your games and analyze it. Every position where you had a clearly better move becomes an exercise here.",
      <Link href="/" className="button button-primary">
        Open a game
      </Link>,
    );
  }
  if (solved.length > 0) {
    return page(
      "Every mistake is solved",
      "Analyze another game to find new exercises, or go through these again.",
      choose,
    );
  }
  if (entries.every(({ game }) => currentSummary(game) === null)) {
    return page(
      "Nothing to practice yet",
      "Exercises come from finished reviews. Analyze one of your saved games to find the positions where you had a clearly better move.",
      choose,
    );
  }
  const inaccuracies = practiceAgenda(entries, { includeInaccuracies: true });
  return page(
    "No mistakes to practice",
    "In the games you have analyzed so far, no move was bad enough to call for practice.",
    <>
      {choose}
      {!scope.includeInaccuracies && inaccuracies.next && (
        <button
          type="button"
          className="button"
          onClick={() => updatePreferences({ practiceInaccuracies: true })}
        >
          Practice inaccuracies too
        </button>
      )}
    </>,
  );
}
