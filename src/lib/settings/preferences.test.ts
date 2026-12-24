// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PREFERENCES,
  readPreferences,
  subscribeToPreferences,
  updatePreferences,
} from "./preferences";

const SOUND_KEY = "chessed.sound.enabled.v1";

function changedElsewhere(key: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key }));
}

describe("preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    changedElsewhere(null);
  });

  it("starts from documented defaults", () => {
    expect(readPreferences()).toEqual({
      saveGames: true,
      moveSounds: true,
      practiceInaccuracies: false,
    });
  });

  it("keeps the sound choice earlier releases stored", () => {
    window.localStorage.setItem(SOUND_KEY, "false");
    changedElsewhere(SOUND_KEY);
    expect(readPreferences().moveSounds).toBe(false);
    updatePreferences({ moveSounds: true });
    expect(window.localStorage.getItem(SOUND_KEY)).toBe("true");
  });

  it("remembers a change and leaves the others alone", () => {
    updatePreferences({ moveSounds: false });
    updatePreferences({ saveGames: false });
    changedElsewhere(null);
    expect(readPreferences()).toEqual({
      ...DEFAULT_PREFERENCES,
      moveSounds: false,
      saveGames: false,
    });
  });

  it("ignores values it does not understand", () => {
    window.localStorage.setItem(SOUND_KEY, "loud");
    changedElsewhere(SOUND_KEY);
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it("returns the same object until something changes", () => {
    const first = readPreferences();
    expect(readPreferences()).toBe(first);
    updatePreferences({ moveSounds: false });
    expect(readPreferences()).not.toBe(first);
  });

  it("notifies this tab and reacts to changes from another", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToPreferences(listener);
    updatePreferences({ moveSounds: false });
    expect(listener).toHaveBeenCalledTimes(1);

    window.localStorage.setItem(SOUND_KEY, "true");
    changedElsewhere(SOUND_KEY);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(readPreferences().moveSounds).toBe(true);

    changedElsewhere("something.else");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    updatePreferences({ moveSounds: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("still applies for this visit when the browser refuses to store it", () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("denied", "SecurityError");
      });
    updatePreferences({ moveSounds: false });
    expect(readPreferences().moveSounds).toBe(false);
    setItem.mockRestore();
  });
});
