import { useMemo } from "react";

import { formatPrincipalVariation, uciMoveToSan } from "@/lib/chess/notation";
import { formatGraphPositionLabel } from "@/lib/review/evaluation-graph";
import { formatEvaluation } from "@/lib/review/format-evaluation";
import type { ReviewMove, WholeGameReview } from "@/lib/review/game-review";
import type { EngineEvaluation } from "@/lib/review/interfaces";
import {
  explainMove,
  type MoveExplanation,
} from "@/lib/review/move-explanation";

import styles from "./move-review.module.css";
import { formatTerminalReason, moveLabel } from "./review-format";

const evaluationText = (evaluation: EngineEvaluation | null | undefined) =>
  evaluation ? formatEvaluation(evaluation) : "Unavailable";

function Explanation({ explanation }: { explanation: MoveExplanation }) {
  return (
    <section
      className={styles.explanation}
      aria-label="Move explanation"
      data-move-explanation={explanation.reason}
    >
      <p>{explanation.summary}</p>
      {explanation.details && explanation.details.length > 0 && (
        <ul>
          {explanation.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StartingPosition({ review }: { review: WholeGameReview }) {
  const evaluation = review.moves[0]?.evaluationBefore;
  return (
    <div className={styles.review}>
      <h3>Starting position</h3>
      <p>
        Engine evaluation:{" "}
        {evaluation ? (
          <strong>{formatEvaluation(evaluation)}</strong>
        ) : (
          "Unavailable"
        )}
      </p>
      <p className={styles.muted}>
        There is no move to explain at the starting position.
      </p>
    </div>
  );
}

function SelectedMove({ move }: { move: ReviewMove }) {
  // The selected move only: a long game never pays for the moves around it.
  const explanation = useMemo(() => explainMove(move), [move]);
  const label = moveLabel(move);
  const variation = formatPrincipalVariation(
    move.fenBefore,
    move.principalVariationUci,
  );
  const best = move.bestMoveUci
    ? uciMoveToSan(move.fenBefore, move.bestMoveUci)
    : null;

  return (
    <div className={styles.review}>
      <div className={styles.heading}>
        <h3>
          {formatGraphPositionLabel(move.moveNumber, move.player, move.san)}
        </h3>
        <span className={styles.label} data-label={label.key}>
          {label.text}
        </span>
      </div>
      <Explanation explanation={explanation} />
      <dl className={styles.facts}>
        <div>
          <dt>Before</dt>
          <dd>{evaluationText(move.evaluationBefore)}</dd>
        </div>
        <div>
          <dt>After</dt>
          <dd>
            {!move.evaluationAfter && move.terminalOutcome
              ? "Terminal position"
              : evaluationText(move.evaluationAfter)}
          </dd>
        </div>
        <div>
          <dt>Centipawn loss</dt>
          <dd>{move.centipawnLoss ?? "Not applicable"}</dd>
        </div>
        <div>
          <dt>Best</dt>
          <dd>{best ?? "Unavailable"}</dd>
        </div>
      </dl>
      {variation && variation.sanMoves.length > 0 && (
        <p className={styles.line}>
          <span>Principal variation</span> {variation.text}
        </p>
      )}
      {move.terminalOutcome && (
        <p className={styles.muted}>
          {formatTerminalReason(move.terminalOutcome.reason)} (
          {move.terminalOutcome.result})
        </p>
      )}
      {move.classification.status === "unavailable" && (
        <p className={styles.muted}>
          The engine evidence required to classify this move is unavailable.
        </p>
      )}
    </div>
  );
}

/** What the review says about the position on the board. */
export function MoveReview({
  currentPly,
  review,
}: {
  currentPly: number;
  review: WholeGameReview;
}) {
  if (currentPly === 0) return <StartingPosition review={review} />;
  const move = review.moves[currentPly - 1];
  return move?.ply === currentPly ? (
    <SelectedMove key={currentPly} move={move} />
  ) : (
    <p className="notice" data-tone="error" role="alert">
      Review data is unavailable for the selected move.
    </p>
  );
}
