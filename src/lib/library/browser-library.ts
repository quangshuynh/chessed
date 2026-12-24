import { readPreferences } from "@/lib/settings/preferences";

import { GameLibrary } from "./game-library";
import { openIndexedDbStorage } from "./indexeddb-storage";

const CHANNEL_NAME = "chessed.library";

let library: GameLibrary | null = null;

/**
 * The page's one library. Created on first use in the browser and kept across
 * client-side navigation, so games held only in this tab survive it too.
 */
export function getGameLibrary(): GameLibrary {
  library ??= new GameLibrary({
    device:
      typeof indexedDB === "undefined"
        ? null
        : openIndexedDbStorage({ factory: indexedDB }),
    channel:
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(CHANNEL_NAME),
    saveToDevice: () => readPreferences().saveGames,
  });
  return library;
}
