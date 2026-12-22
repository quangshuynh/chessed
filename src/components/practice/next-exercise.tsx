import { useMemo } from "react";

import { LinkedBoard } from "@/components/board/match-board";
import { GameRibbon } from "@/components/game-ribbon";
import { gameFacts } from "@/components/game-text";
import workspace from "@/components/workspace.module.css";
import {
  currentSummary,
  practicePlies,
  practiceProgress,
  type PracticeScope,
} from "@/lib/library/library-query";
import {
  practiceSides,
  taskPosition,
  type PracticeTask,
} from "@/lib/library/practice-agenda";

import { practiceHref, PracticeLink, practiceTitle } from "./practice-link";
import { practiceMarks } from "./practice-marks";
import styles from "./practice.module.css";

/** The position to solve next, where the exercise itself will show it. */
export function NextPosition({ task }: { task: PracticeTask }) {
  const position = useMemo(() => taskPosition(task), [task]);
  const { game } = task.entry;
  return (
    position && (
      <section className={workspace.board} aria-label="Next position">
        <LinkedBoard
          id="next-position"
          href={practiceHref(game.id, task.side)}
          game={game}
          orientation={task.side}
          {...position}
        />
      </section>
    )
  );
}

/** Whose mistakes come next, how the game went, and the way in. */
export function NextExercise({
  task: { entry, ply, side },
  scope,
  linkClass,
}: {
  task: PracticeTask;
  scope: PracticeScope;
  linkClass: string;
}) {
  const { game, practice } = entry;
  return (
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
                className={color === side ? linkClass : "button"}
              />
            )
          );
        })}
      </div>
    </section>
  );
}
