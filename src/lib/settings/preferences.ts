export interface Preferences {
  /** Keep imported games, reviews, and practice on this device. */
  saveGames: boolean;
  moveSounds: boolean;
  /** Offer inaccuracies as practice positions too. */
  practiceInaccuracies: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  saveGames: true,
  moveSounds: true,
  practiceInaccuracies: false,
};

const STORAGE_KEYS: Record<keyof Preferences, string> = {
  saveGames: "chessed.library.save.v1",
  moveSounds: "chessed.sound.enabled.v1",
  practiceInaccuracies: "chessed.practice.inaccuracies.v1",
};
const NAMES = Object.keys(STORAGE_KEYS) as (keyof Preferences)[];

const listeners = new Set<() => void>();
let current: Preferences | null = null;

function load(): Preferences {
  const loaded = { ...DEFAULT_PREFERENCES };
  for (const name of NAMES) {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEYS[name]);
      if (stored === "true" || stored === "false") {
        loaded[name] = stored === "true";
      }
    } catch {
      // Storage may be blocked; the defaults still work.
    }
  }
  return loaded;
}

/** The returned object is stable until a preference changes. */
export function readPreferences(): Preferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  current ??= load();
  return current;
}

export function updatePreferences(change: Partial<Preferences>): void {
  current = { ...readPreferences(), ...change };
  for (const name of NAMES) {
    if (change[name] === undefined) continue;
    try {
      window.localStorage.setItem(STORAGE_KEYS[name], String(change[name]));
    } catch {
      // The change still applies until the page is closed.
    }
  }
  for (const listener of [...listeners]) listener();
}

function handleStorage(event: StorageEvent): void {
  // A null key means the whole storage area was cleared.
  if (event.key !== null && !Object.values(STORAGE_KEYS).includes(event.key)) {
    return;
  }
  current = null;
  for (const listener of [...listeners]) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", handleStorage);
}

export function subscribeToPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
