"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, type RefObject } from "react";

import { gameFacts, gameName } from "@/components/game-text";
import {
  useBrowserLibrary,
  usePreferences,
} from "@/components/library/use-library";
import { PageWait } from "@/components/page-message";
import { ReviewStatus } from "@/components/review/review-status";
import { describeTabOnlyGame } from "@/components/review/saving-notes";
import {
  useGameReview,
  type PracticeRecords,
} from "@/components/review/use-game-review";
import { UnopenedGame } from "@/components/unopened-game";
import { useFocusHandover } from "@/components/use-focus-handover";
import { usePageTitle } from "@/components/use-page-title";
import { reviewGame } from "@/lib/analysis/review-game";
import { createStockfishAnalyzer } from "@/lib/analysis/stockfish";
import { getGameLibrary } from "@/lib/library/browser-library";
import type { GameLibrary } from "@/lib/library/game-library";
import { progressThrough } from "@/lib/library/library-query";
import type { FoundGame } from "@/lib/library/open-game";
import type { SavedGame } from "@/lib/library/saved-game";
import {
  buildEvaluationGraph,
  toEvaluationTrace,
} from "@/lib/review/evaluation-graph";
import type { WholeGameReview } from "@/lib/review/game-review";
import type { EngineFactory } from "@/lib/review/interfaces";
import { opponentOf, type PlayerColor } from "@/lib/review/move-quality";
import { playNavigationSound } from "@/lib/review/navigation-sound";
import {
  readReviewSession,
  type ReviewSessionPayload,
} from "@/lib/review/session-store";
import { updatePreferences } from "@/lib/settings/preferences";
import {
  mergeOutcomes,
  practiceStateOf,
  type PracticeOutcome,
  type PracticeOutcomes,
} from "@/lib/training/practice-outcome";
import {
  nextPracticeSet,
  selectPracticePositions,
  type PracticePosition,
} from "@/lib/training/practice-positions";
import type { PracticeSession } from "@/lib/training/practice-session";

import { PracticeLink, practiceTitle } from "./practice-link";
import { practiceMarks } from "./practice-marks";
import { PracticeSitting } from "./practice-sitting";
import { PracticeSummaryView } from "./practice-summary";
import styles from "./practice.module.css";

export interface PracticePageProps {
  gameId: string;
  /** From the link. Without it, the side the reader played, if known. */
  side?: PlayerColor;
  library?: GameLibrary;
  sessionReader?: (sessionId: string) => ReviewSessionPayload | undefined;
  analyzerFactory?: EngineFactory;
  reviewRunner?: typeof reviewGame;
  soundPlayer?: typeof playNavigationSound;
}

const SIDES: readonly PlayerColor[] = ["white", "black"];

export function PracticePage({
  gameId,
  side: linkedSide,
  library: providedLibrary,
  sessionReader = readReviewSession,
  analyzerFactory = createStockfishAnalyzer,
  reviewRunner = reviewGame,
  soundPlayer = playNavigationSound,
}: PracticePageProps) {
  const library = useBrowserLibrary(providedLibrary, getGameLibrary);
  const { cancel, opened, practice, start, state } = useGameReview({
    id: gameId,
    library,
    readSession: sessionReader,
    analyzerFactory,
    reviewRunner,
  });

  const messageRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);
  // Every step of an analysis takes the button away that led there.
  const handover = useFocusHandover(
    () => messageRef.current ?? questionRef.current,
  );

  usePageTitle(
    opened?.status === "found" ? `Practice: ${gameName(opened.game)}` : null,
  );

  if (!library || !opened) return <PageWait>Opening the game…</PageWait>;
  if (opened.status !== "found") return <UnopenedGame opened={opened} />;
  const { game } = opened;
  if (state.status === "checking") {
    return <PageWait>Looking for a saved review…</PageWait>;
  }
  if (state.status !== "complete") {
    return (
      <main className={styles.page} {...handover}>
        <h1>{gameName(game)}</h1>
        <p className={styles.subtitle}>
          Practice uses the positions of a finished review, so this game needs
          to be analyzed first.
        </p>
        <ReviewStatus
          found={opened}
          state={state}
          offer={null}
          messageRef={messageRef}
          onAnalyze={() => void start()}
          onCancel={cancel}
        />
        <p>
          <Link
            href={`/review/${encodeURIComponent(game.id)}`}
            className="text-link"
          >
            Go to the review instead
          </Link>
        </p>
      </main>
    );
  }
  const side = linkedSide ?? game.playerColor;
  return side ? (
    <GamePractice
      // The other side is another exercise altogether.
      key={`${gameId}:${side}`}
      found={opened}
      library={library}
      review={state.review}
      practice={practice}
      side={side}
      // The controls that ran the analysis on this page are gone.
      takeFocus={state.origin.kind === "fresh"}
      analyzerFactory={analyzerFactory}
      soundPlayer={soundPlayer}
    />
  ) : (
    <SideChoice
      heading="Whose mistakes do you want to practice?"
      headingRef={questionRef}
      game={game}
      review={state.review}
      practice={practice}
      sides={SIDES}
    />
  );
}

/** A page without a session, and the ways to get one. */
function SideChoice({
  heading,
  headingRef,
  game,
  review,
  practice,
  sides,
  onIncludeInaccuracies,
}: {
  heading: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  game: SavedGame;
  review: WholeGameReview;
  practice: PracticeRecords;
  sides: readonly PlayerColor[];
  onIncludeInaccuracies?: () => void;
}) {
  const { practiceInaccuracies } = usePreferences();
  const offers = sides.map((side) => {
    const plies = selectPracticePositions(review, side, {
      includeInaccuracies: practiceInaccuracies,
    }).map(({ move }) => move.ply);
    return { side, progress: progressThrough(plies, practice[side]) };
  });
  const nothing = offers.every(({ progress }) => progress.total === 0);
  return (
    <main className={styles.page}>
      <h1 ref={headingRef} tabIndex={-1}>
        {heading}
      </h1>
      <p className={styles.subtitle}>
        {gameName(game)}. {gameFacts(game)}.
      </p>
      {sides.length > 1 && nothing && (
        <p>Neither player made mistakes that call for practice.</p>
      )}
      <div className={styles.actions}>
        {offers.map(({ progress, side }) => (
          <PracticeLink
            key={side}
            game={game}
            side={side}
            progress={progress}
          />
        ))}
        {onIncludeInaccuracies && (
          <button
            type="button"
            className="button"
            onClick={onIncludeInaccuracies}
          >
            Practice inaccuracies too
          </button>
        )}
        <Link
          href={`/review/${encodeURIComponent(game.id)}`}
          className="button"
        >
          Back to the review
        </Link>
      </div>
    </main>
  );
}

interface Round {
  id: number;
  /** Every position of this side, whether or not it is part of the sitting. */
  pool: readonly PracticePosition[];
  positions: readonly PracticePosition[];
  finished: PracticeSession | null;
}

function GamePractice({
  found,
  library,
  review,
  practice,
  side,
  takeFocus,
  analyzerFactory,
  soundPlayer,
}: {
  found: FoundGame;
  library: GameLibrary;
  review: WholeGameReview;
  practice: PracticeRecords;
  side: PlayerColor;
  takeFocus: boolean;
} & Required<Pick<PracticePageProps, "analyzerFactory" | "soundPlayer">>) {
  const { game, parsed } = found;
  const { practiceInaccuracies } = usePreferences();
  const [outcomes, setOutcomes] = useState<PracticeOutcomes>(
    practice[side]?.outcomes ?? {},
  );
  const [unsaved, setUnsaved] = useState(false);
  const poolWith = (includeInaccuracies: boolean) =>
    selectPracticePositions(review, side, { includeInaccuracies });
  // Fixed once dealt: neither a setting nor another tab changes a sitting.
  const [round, setRound] = useState((): Round => {
    const pool = poolWith(practiceInaccuracies);
    return {
      id: 1,
      pool,
      positions: nextPracticeSet(pool, outcomes),
      finished: null,
    };
  });
  const trace = useMemo(
    () => toEvaluationTrace(buildEvaluationGraph(review)),
    [review],
  );

  const recordOutcome = useCallback(
    (ply: number, outcome: PracticeOutcome) => {
      setOutcomes((known) => mergeOutcomes(known, { [ply]: outcome }));
      library
        .recordPractice({ gameId: game.id, side, outcomes: { [ply]: outcome } })
        .then(
          (home) => setUnsaved(home === null),
          () => setUnsaved(true),
        );
    },
    [game.id, library, side],
  );
  const finish = useCallback(
    (session: PracticeSession) =>
      setRound((current) => ({ ...current, finished: session })),
    [],
  );
  const deal = (positions: readonly PracticePosition[], pool = round.pool) =>
    setRound({ id: round.id + 1, pool, positions, finished: null });

  const plies = round.pool.map(({ move }) => move.ply);
  const marksFor = (currentPly?: number) =>
    practiceMarks(plies, outcomes, currentPly);

  if (round.positions.length === 0) {
    const name = game.playerColor === side ? "You" : game[side].name;
    const more = poolWith(true);
    return (
      <SideChoice
        heading={`${name} made no mistakes here that call for practice`}
        game={game}
        review={review}
        practice={practice}
        sides={[opponentOf(side)]}
        onIncludeInaccuracies={
          !practiceInaccuracies && nextPracticeSet(more, outcomes).length > 0
            ? () => {
                updatePreferences({ practiceInaccuracies: true });
                deal(nextPracticeSet(more, outcomes), more);
              }
            : undefined
        }
      />
    );
  }

  const title = practiceTitle(game, side);
  if (round.finished) {
    const { remaining, total } = progressThrough(plies, { outcomes });
    const next = nextPracticeSet(round.pool, outcomes);
    const available = round.pool.filter(
      ({ move }) => practiceStateOf(outcomes, move.ply) !== "withdrawn",
    );
    return (
      <PracticeSummaryView
        title={title}
        gameId={game.id}
        session={round.finished}
        trace={trace}
        marks={marksFor()}
        left={remaining}
        next={next.length}
        available={total}
        note={
          unsaved
            ? "These results could not be saved, so they are gone once you leave."
            : found.home === "tab"
              ? describeTabOnlyGame(found.tabReason)
              : null
        }
        onContinue={() => deal(next)}
        onRepeat={() => deal(available)}
      />
    );
  }
  return (
    <PracticeSitting
      key={round.id}
      game={game}
      parsed={parsed}
      side={side}
      title={title}
      initialPositions={round.positions}
      trace={trace}
      marksFor={marksFor}
      takeFocus={takeFocus || round.id > 1}
      analyzerFactory={analyzerFactory}
      soundPlayer={soundPlayer}
      onOutcome={recordOutcome}
      onFinish={finish}
    />
  );
}
