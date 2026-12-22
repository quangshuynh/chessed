"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { Board, type BoardArrow } from "@/components/board/board";
import { externalLinkLabel, gameFacts } from "@/components/game-text";
import { FavoriteButton } from "@/components/library/favorite-button";
import {
  useBrowserLibrary,
  usePreferences,
} from "@/components/library/use-library";
import { PageMessage } from "@/components/page-message";
import { reviewGame } from "@/lib/analysis/review-game";
import { StockfishAnalyzer } from "@/lib/analysis/stockfish";
import { getMoveSound } from "@/lib/chess/move-sound";
import { getGameLibrary } from "@/lib/library/browser-library";
import type { GameLibrary } from "@/lib/library/game-library";
import { progressThrough } from "@/lib/library/library-query";
import type { SavedGame } from "@/lib/library/saved-game";
import { buildEvaluationGraph } from "@/lib/review/evaluation-graph";
import { summarizeGame } from "@/lib/review/game-summary";
import type { EngineAnalyzer } from "@/lib/review/interfaces";
import type { PlayerColor } from "@/lib/review/move-quality";
import { playNavigationSound } from "@/lib/review/navigation-sound";
import {
  readReviewSession,
  type ReviewSessionPayload,
} from "@/lib/review/session-store";
import { readPreferences, updatePreferences } from "@/lib/settings/preferences";
import type { ChessComPlayerProfile } from "@/lib/sources/chesscom/types";
import { selectPracticePositions } from "@/lib/training/practice-positions";

import {
  downloadReportFile,
  writeToClipboard,
  type ReportFile,
} from "./browser-output";
import { EvaluationGraphView } from "./evaluation-graph";
import { GameSummaryView, type PracticeOffer } from "./game-summary";
import { reviewNavigationStep } from "./keyboard-navigation";
import { MoveList } from "./move-list";
import { MoveReview } from "./move-review";
import { PlayerIdentity, type AccuracyState } from "./player-identity";
import { ReviewActions } from "./review-actions";
import { moveLabel } from "./review-format";
import styles from "./review-page.module.css";
import { ReviewStatus } from "./review-status";
import {
  useGameReview,
  type FoundGame,
  type GameReviewState,
  type PracticeRecords,
} from "./use-game-review";
import { loadChessComProfile, usePlayerProfiles } from "./use-player-profiles";

export type { ReportFile };

export interface ReviewPageProps {
  sessionId: string;
  library?: GameLibrary;
  sessionReader?: (sessionId: string) => ReviewSessionPayload | undefined;
  analyzerFactory?: () => EngineAnalyzer;
  reviewRunner?: typeof reviewGame;
  profileLoader?: (username: string) => Promise<ChessComPlayerProfile>;
  soundPlayer?: typeof playNavigationSound;
  clipboardWriter?: (text: string) => Promise<void>;
  reportDownloader?: (file: ReportFile) => void;
}

const SUMMARY_ID = "game-summary";
const OPPOSITE: Record<PlayerColor, PlayerColor> = {
  white: "black",
  black: "white",
};
const WINNERS: Partial<Record<SavedGame["result"], PlayerColor>> = {
  "1-0": "white",
  "0-1": "black",
};
/** Moves with a clearly better alternative worth drawing on the board. */
const SHOWS_BEST_MOVE = new Set(["inaccuracy", "mistake", "blunder", "miss"]);
const ACCURACY_STATES: Record<GameReviewState["status"], AccuracyState> = {
  checking: "idle",
  idle: "idle",
  running: "running",
  cancelled: "unavailable",
  failed: "unavailable",
  complete: "complete",
};

function createAnalyzer(): EngineAnalyzer {
  return new StockfishAnalyzer();
}

export function ReviewPage({
  sessionId,
  library: providedLibrary,
  sessionReader = readReviewSession,
  analyzerFactory = createAnalyzer,
  reviewRunner = reviewGame,
  profileLoader = loadChessComProfile,
  soundPlayer = playNavigationSound,
  clipboardWriter = writeToClipboard,
  reportDownloader = downloadReportFile,
}: ReviewPageProps) {
  const library = useBrowserLibrary(providedLibrary, getGameLibrary);
  const { cancel, opened, practice, start, state } = useGameReview({
    id: sessionId,
    library,
    readSession: sessionReader,
    analyzerFactory,
    reviewRunner,
  });

  if (!library || !opened) return <PageMessage>Opening the game…</PageMessage>;
  if (opened.status !== "found") return <UnopenedGame reason={opened.status} />;
  return (
    <GameReview
      // A different link starts over: position, orientation, and messages.
      key={sessionId}
      found={opened}
      library={library}
      state={state}
      practice={practice}
      onAnalyze={() => void start()}
      onCancel={cancel}
      profileLoader={profileLoader}
      soundPlayer={soundPlayer}
      clipboardWriter={clipboardWriter}
      reportDownloader={reportDownloader}
    />
  );
}

const UNOPENED = {
  missing:
    "Review session not found. The game may have been removed, or it was opened in another browser.",
  unreadable: "Stored PGN could not be parsed.",
  unavailable:
    "Your saved games cannot be reached right now, so this one may still exist. Close other Chessed tabs and reload this page, or open the game again.",
} as const;

function UnopenedGame({ reason }: { reason: keyof typeof UNOPENED }) {
  return (
    <PageMessage
      tone="problem"
      actions={
        <>
          <Link href="/" className="button button-primary">
            Open a game
          </Link>
          <Link href="/library" className="button">
            Go to your library
          </Link>
        </>
      }
    >
      {UNOPENED[reason]}
    </PageMessage>
  );
}

function GameReview({
  found,
  library,
  state,
  practice,
  onAnalyze,
  onCancel,
  profileLoader,
  soundPlayer,
  clipboardWriter,
  reportDownloader,
}: {
  found: FoundGame;
  library: GameLibrary;
  state: GameReviewState;
  practice: PracticeRecords;
  onAnalyze: () => void;
  onCancel: () => void;
} & Required<
  Pick<
    ReviewPageProps,
    "profileLoader" | "soundPlayer" | "clipboardWriter" | "reportDownloader"
  >
>) {
  const { game, parsed } = found;
  const review = state.status === "complete" ? state.review : null;
  const { moveSounds, practiceInaccuracies } = usePreferences();
  const [currentPly, setCurrentPly] = useState(0);
  const [bottomColor, setBottomColor] = useState<PlayerColor>(
    game.playerColor ?? "white",
  );
  const [fenCopy, setFenCopy] = useState<"copied" | "failed" | null>(null);
  const profiles = usePlayerProfiles(game, profileLoader);
  const plyRef = useRef(0);
  const boardRef = useRef<HTMLElement>(null);
  const hintId = useId();

  /** The single navigation path shared by every control and shortcut. */
  const navigate = useCallback(
    (resolve: (current: number) => number) => {
      const target = Math.max(
        0,
        Math.min(resolve(plyRef.current), parsed.moves.length),
      );
      if (target === plyRef.current) return;
      plyRef.current = target;
      setCurrentPly(target);
      // A copy confirmation describes one position; it never follows navigation.
      setFenCopy(null);
      const move = parsed.moves[target - 1];
      if (move && readPreferences().moveSounds) soundPlayer(getMoveSound(move));
    },
    [parsed, soundPlayer],
  );
  const navigateTo = useCallback(
    (ply: number) => navigate(() => ply),
    [navigate],
  );
  const stepBy = useCallback(
    (offset: number) => navigate((current) => current + offset),
    [navigate],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const step = reviewNavigationStep(event);
      if (step === null) return;
      event.preventDefault();
      stepBy(step);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepBy]);

  // All of this is read off the finished review: no engine, no network.
  const graph = useMemo(
    () => (review ? buildEvaluationGraph(review) : null),
    [review],
  );
  const summary = useMemo(
    () => (review ? summarizeGame(review, WINNERS[game.result] ?? null) : null),
    [game.result, review],
  );
  const offer = useMemo((): PracticeOffer | null => {
    if (!review) return null;
    const offerTo = (side: PlayerColor) => {
      const positions = selectPracticePositions(review, side, {
        includeInaccuracies: practiceInaccuracies,
      });
      const plies = positions.map(({ move }) => move.ply);
      return { positions, progress: progressThrough(plies, practice[side]) };
    };
    return { white: offerTo("white"), black: offerTo("black") };
  }, [practice, practiceInaccuracies, review]);

  const lastMove = parsed.moves[currentPly - 1];
  const reviewedMove = review?.moves[currentPly - 1];
  const arrows = useMemo((): BoardArrow[] => {
    const best = reviewedMove?.bestMoveUci;
    return best && SHOWS_BEST_MOVE.has(moveLabel(reviewedMove).key)
      ? [{ from: best.slice(0, 2), to: best.slice(2, 4), tone: "best" }]
      : [];
  }, [reviewedMove]);

  async function copyFen() {
    const ply = currentPly;
    const status = await clipboardWriter(parsed.positions[ply]).then(
      () => "copied" as const,
      () => "failed" as const,
    );
    if (plyRef.current === ply) setFenCopy(status);
  }

  function showFromSummary(ply: number) {
    navigateTo(ply);
    boardRef.current?.scrollIntoView({ block: "nearest" });
  }

  function renderPlayer(boardSide: "top" | "bottom") {
    const color = boardSide === "bottom" ? bottomColor : OPPOSITE[bottomColor];
    return (
      <div
        className={styles.boardPlayer}
        aria-label={boardSide === "top" ? "Top player" : "Bottom player"}
      >
        <PlayerIdentity
          color={color}
          name={game[color].name}
          rating={game[color].rating}
          profile={profiles[color]}
          boardSide={boardSide}
          playerRole={game.playerColor === color ? "reviewed" : "opponent"}
          accuracy={review?.accuracy[color]}
          accuracyState={ACCURACY_STATES[state.status]}
          accuracyMethodology={review?.accuracy.methodology.version}
        />
      </div>
    );
  }

  const players = `${game.white.name} vs ${game.black.name}`;
  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <header className={styles.header}>
          <div>
            <h1>{players}</h1>
            <p>
              {gameFacts(game)}
              {game.url && (
                <>
                  {" "}
                  <a
                    href={game.url}
                    className="text-link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {externalLinkLabel(game.url)}
                  </a>
                </>
              )}
            </p>
          </div>
          <FavoriteButton
            favorite={game.favorite}
            gameName={players}
            onChange={(favorite) => void library.setFavorite(game.id, favorite)}
          />
        </header>
        <section
          ref={boardRef}
          className={styles.boardPanel}
          aria-label="Game board and navigation"
        >
          <div className={styles.boardStack} data-board-stack>
            {renderPlayer("top")}
            <div
              className={styles.boardFrame}
              data-board-orientation={bottomColor}
            >
              <Board
                id="review-board"
                fen={parsed.positions[currentPly]}
                orientation={bottomColor}
                lastMove={
                  lastMove && {
                    from: lastMove.uci.slice(0, 2),
                    to: lastMove.uci.slice(2, 4),
                  }
                }
                arrows={arrows}
              />
            </div>
            {renderPlayer("bottom")}
          </div>
          <div className={styles.navigation}>
            <button
              type="button"
              className="button"
              onClick={() => stepBy(-1)}
              disabled={currentPly === 0}
              aria-keyshortcuts="ArrowLeft"
              aria-describedby={hintId}
            >
              Previous
            </button>
            <p>
              {currentPly === 0 ? "Starting position" : `Ply ${currentPly}`} /{" "}
              {parsed.moves.length}
            </p>
            <button
              type="button"
              className="button"
              onClick={() => stepBy(1)}
              disabled={currentPly >= parsed.moves.length}
              aria-keyshortcuts="ArrowRight"
              aria-describedby={hintId}
            >
              Next
            </button>
            <button
              type="button"
              className="button button-quiet"
              aria-label={`Flip board. Current orientation: ${bottomColor}`}
              aria-pressed={bottomColor === "black"}
              onClick={() => setBottomColor((color) => OPPOSITE[color])}
            >
              <span>
                Flip<span className={styles.wideOnly}> board</span>
              </span>
            </button>
          </div>
        </section>
        <aside className={styles.panel} data-review-panel>
          <div className={styles.panelColumns}>
            <section
              className={styles.analysis}
              aria-labelledby="analysis-heading"
            >
              <h2 id="analysis-heading" className="visually-hidden">
                Analysis
              </h2>
              <ReviewStatus
                found={found}
                state={state}
                offer={offer}
                summaryId={SUMMARY_ID}
                onAnalyze={onAnalyze}
                onCancel={onCancel}
              />
              {review && graph && summary && (
                <div className={styles.evidence}>
                  <EvaluationGraphView
                    graph={graph}
                    moments={summary.moments}
                    selectedIndex={currentPly}
                    onSelectPosition={navigateTo}
                  />
                  <MoveReview currentPly={currentPly} review={review} />
                </div>
              )}
            </section>
            <section className={styles.moves} aria-labelledby="moves-heading">
              <div className={styles.movesHeading}>
                <h2 id="moves-heading">Moves</h2>
                <button
                  type="button"
                  className="button button-quiet button-small"
                  onClick={() => void copyFen()}
                  title="Copy the selected position's FEN"
                >
                  Copy FEN
                </button>
                <button
                  type="button"
                  className="button button-quiet button-small"
                  aria-pressed={!moveSounds}
                  aria-label={
                    moveSounds ? "Mute move sounds" : "Unmute move sounds"
                  }
                  onClick={() => updatePreferences({ moveSounds: !moveSounds })}
                >
                  Sound {moveSounds ? "on" : "off"}
                </button>
              </div>
              <p className={styles.actionStatus} role="status">
                {fenCopy === "copied" &&
                  (currentPly === 0
                    ? "Copied FEN of the starting position."
                    : `Copied FEN after ply ${currentPly}.`)}
              </p>
              {fenCopy === "failed" && (
                <div className="notice" data-tone="error" role="alert">
                  Clipboard access was unavailable. Copy the FEN manually:
                  <input
                    className="field"
                    type="text"
                    readOnly
                    value={parsed.positions[currentPly]}
                    aria-label="Selected position FEN"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </div>
              )}
              <MoveList
                game={parsed}
                review={review}
                currentPly={currentPly}
                onSelect={navigateTo}
                describedBy={hintId}
              />
              <p id={hintId} className={styles.hint}>
                Keyboard: <kbd>Left Arrow</kbd> previous move,{" "}
                <kbd>Right Arrow</kbd> next move.
              </p>
            </section>
          </div>
        </aside>
      </div>
      {review && summary && offer && (
        <GameSummaryView
          id={SUMMARY_ID}
          game={game}
          review={review}
          summary={summary}
          offer={offer}
          onSelect={showFromSummary}
        >
          <ReviewActions
            review={review}
            headers={parsed.headers}
            onAnalyze={onAnalyze}
            onDownload={reportDownloader}
          />
        </GameSummaryView>
      )}
    </main>
  );
}
