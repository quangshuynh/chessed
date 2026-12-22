import { useMemo, useState, type Ref } from "react";

import { plural } from "@/components/format";
import {
  FoundGameRow,
  GameList,
  GameRow,
  type RowOpening,
} from "@/components/library/game-list";
import type { LibraryEntry } from "@/lib/library/game-library";
import type { PracticeScope } from "@/lib/library/library-query";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

import { describeOpeningProblem } from "./describe-opening-problem";
import styles from "./home-page.module.css";
import type { FoundGame, FoundGames } from "./use-found-games";

const ROWS_PER_PART = 20;

/** Games to choose from, with whatever the library already knows of them. */
export function FoundGamesList({
  found,
  entries,
  scope,
  titleRef,
  onPoint,
  onOpen,
  onClose,
}: {
  found: FoundGames;
  entries: readonly LibraryEntry[];
  scope: PracticeScope;
  titleRef: Ref<HTMLHeadingElement>;
  onPoint: (game: FoundGame) => void;
  onOpen: (payload: ReviewSessionPayload) => Promise<void>;
  onClose: () => void;
}) {
  const [opened, setOpened] = useState<{
    game: FoundGame;
    state: RowOpening["state"];
  } | null>(null);
  const saved = useMemo(
    () => new Map(entries.map((entry) => [entry.game.externalId, entry])),
    [entries],
  );

  async function open(game: FoundGame) {
    if (opened?.state === "opening") return;
    setOpened({ game, state: "opening" });
    try {
      await onOpen(game.payload);
    } catch (error) {
      setOpened({ game, state: { problem: describeOpeningProblem(error) } });
    }
  }

  return (
    <section className={styles.found}>
      <div className={styles.labels}>
        <h2 ref={titleRef} tabIndex={-1}>
          {found.title}
        </h2>
        <button
          type="button"
          className="button button-quiet button-small"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <GameList label={found.title} entries={found.games} size={ROWS_PER_PART}>
        {(game, index) => {
          const { preview } = game;
          const opening: RowOpening = {
            open: () => void open(game),
            point: () => onPoint(game),
            state: opened?.game === game ? opened.state : null,
          };
          const entry = preview.externalId && saved.get(preview.externalId);
          return entry ? (
            <GameRow
              key={index}
              entry={entry}
              side={preview.playerColor ?? entry.game.playerColor}
              scope={scope}
              opening={opening}
            />
          ) : (
            <FoundGameRow key={index} game={preview} opening={opening} />
          );
        }}
      </GameList>
      {found.withoutMoves > 0 && (
        <p className={styles.remark}>
          {plural(found.withoutMoves, "game")} without moves{" "}
          {found.withoutMoves === 1 ? "is" : "are"} left out.
        </p>
      )}
    </section>
  );
}
