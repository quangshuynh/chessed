import Image from "next/image";
import { useState } from "react";

import { COLOR_NAMES } from "@/components/game-text";
import type { PlayerAccuracy } from "@/lib/review/accuracy";
import type { WholeGameReview } from "@/lib/review/game-review";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { ChessComPlayerProfile } from "@/lib/sources/chesscom/types";

import styles from "./player-identity.module.css";
import { formatAccuracy, formatAccuracyCoverage } from "./review-format";

export type AccuracyState = "idle" | "running" | "unavailable" | "complete";

/** Only pictures from Chess.com's own upload host are ever requested. */
function allowedAvatarUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "images.chesscomfiles.com" &&
      url.pathname.startsWith("/uploads/")
      ? value
      : null;
  } catch {
    return null;
  }
}

function describeAccuracy(
  color: PlayerColor,
  state: AccuracyState,
  accuracy: PlayerAccuracy | undefined,
): { text: string; label: string } {
  const subject = `${COLOR_NAMES[color]} player Chessed Accuracy`;
  if (state === "running") {
    return { text: "Analyzing…", label: `${subject} analyzing` };
  }
  if (state === "unavailable") {
    return {
      text: "Unavailable",
      label: `${subject} unavailable because analysis did not complete`,
    };
  }
  if (state === "idle" || !accuracy) {
    return { text: "—", label: `${subject} not analyzed` };
  }
  const value = formatAccuracy(accuracy.value);
  const coverage = formatAccuracyCoverage(accuracy);
  return value
    ? { text: value, label: `${subject} ${value}. ${coverage}` }
    : {
        text: "—",
        label: `${subject} unavailable. No scoreable moves. ${coverage}`,
      };
}

export function PlayerIdentity({
  color,
  name,
  rating,
  profile,
  boardSide,
  playerRole,
  accuracy,
  accuracyState,
  accuracyMethodology,
}: {
  color: PlayerColor;
  name: string;
  rating: number | null;
  profile?: ChessComPlayerProfile | null;
  boardSide: "top" | "bottom";
  playerRole?: "reviewed" | "opponent";
  accuracy?: PlayerAccuracy;
  /** Leave out where accuracy has no place, such as while practising. */
  accuracyState?: AccuracyState;
  accuracyMethodology?: WholeGameReview["accuracy"]["methodology"]["version"];
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const avatarUrl = allowedAvatarUrl(profile?.avatarUrl);
  const shown =
    accuracyState && describeAccuracy(color, accuracyState, accuracy);

  return (
    <div
      className={styles.player}
      data-player-color={color}
      data-board-side={boardSide}
      data-player-role={playerRole}
    >
      <span className={styles.avatar} data-color={color} aria-hidden="true">
        {avatarUrl && failedUrl !== avatarUrl ? (
          <Image
            src={avatarUrl}
            alt=""
            width={36}
            height={36}
            onError={() => setFailedUrl(avatarUrl)}
          />
        ) : (
          // Spread by characters, so that an emoji is not cut in half.
          <span>{[...name.trim()].at(0)?.toUpperCase() ?? "?"}</span>
        )}
      </span>
      <span className={styles.name}>
        <strong>{name}</strong>
        {rating !== null && <small>{rating}</small>}
      </span>
      {shown && (
        <>
          <span className="visually-hidden">{shown.label}</span>
          <span
            className={styles.accuracy}
            aria-hidden="true"
            data-accuracy-color={color}
            data-accuracy-methodology={accuracyMethodology}
          >
            {accuracyState === "complete" &&
              accuracy &&
              accuracy.unavailableMoveCount > 0 && (
                <small className={styles.coverage}>
                  {formatAccuracyCoverage(accuracy)}
                </small>
              )}
            <small>Accuracy</small> <strong>{shown.text}</strong>
          </span>
        </>
      )}
    </div>
  );
}
