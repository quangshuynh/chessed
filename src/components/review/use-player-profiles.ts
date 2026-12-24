import { useEffect, useState } from "react";

import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { ChessComPlayerProfile } from "@/lib/sources/chesscom/types";

export type ProfileLoader = (
  username: string,
) => Promise<ChessComPlayerProfile>;

export async function loadChessComProfile(
  username: string,
): Promise<ChessComPlayerProfile> {
  const response = await fetch(
    `/api/chesscom/${encodeURIComponent(username)}/profile`,
  );
  if (!response.ok) throw new Error("Profile unavailable");
  return (await response.json()) as ChessComPlayerProfile;
}

type Profiles = Partial<Record<PlayerColor, ChessComPlayerProfile | null>>;

/** Pictures for Chess.com games. Names in a pasted PGN are never looked up. */
export function usePlayerProfiles(
  game: SavedGame,
  loadProfile: ProfileLoader,
): Profiles {
  const [profiles, setProfiles] = useState<Profiles>({});
  const white = game.white.name;
  const black = game.black.name;
  const known = game.source === "chesscom";

  useEffect(() => {
    if (!known) return;
    let current = true;
    void Promise.all(
      [white, black].map((name) => loadProfile(name).catch(() => null)),
    ).then(([whiteProfile, blackProfile]) => {
      if (current) setProfiles({ white: whiteProfile, black: blackProfile });
    });
    return () => {
      current = false;
    };
  }, [black, known, loadProfile, white]);

  return profiles;
}
