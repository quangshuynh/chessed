import { formatTimestampDay } from "@/components/format";
import type { TabOnlyReason } from "@/lib/library/game-library";

import type {
  ReviewOrigin,
  SavingResult,
  UnusableReview,
} from "./use-game-review";

const TAB_ONLY = "Kept until you reload or close this tab:";
const TAB_REASONS: Record<TabOnlyReason, string> = {
  disabled: "saving is turned off in Settings.",
  unavailable: "Chessed cannot store anything in this browser right now.",
  "library-full":
    "your library is full. Remove games you no longer need to make room.",
  quota:
    "the browser has no storage space left for Chessed. You can free some up in Settings.",
};

const NOT_SAVED: Record<
  Extract<SavingResult, { status: "not-saved" }>["reason"],
  string
> = {
  "game-removed":
    "This game was removed from the library, so its review was not saved.",
  unconfirmed:
    "The engine failed while double-checking a move, so this review is not saved. Analyze the game again for a complete one.",
  incompatible:
    "This review could not be saved. It stays here until you leave the page.",
  failed:
    "This review could not be saved. It stays here until you leave the page.",
};

export function describeTabOnlyGame(reason: TabOnlyReason): string {
  return `${TAB_ONLY} ${TAB_REASONS[reason]}`;
}

function describeSaving(
  saving: SavingResult,
  tabReason: TabOnlyReason | null,
): string {
  switch (saving.status) {
    case "saved":
      return "Saved on this device.";
    case "tab-only":
      if (saving.reason === "tab-game") {
        return describeTabOnlyGame(tabReason ?? "unavailable");
      }
      return saving.reason === "full"
        ? `${TAB_ONLY} reviews of your favorite games already fill the space for reviews.`
        : describeTabOnlyGame(saving.reason);
    case "not-saved":
      return NOT_SAVED[saving.reason];
  }
}

/** Where the review on screen came from and where it will be next time. */
export function describeOrigin(
  origin: ReviewOrigin,
  tabReason: TabOnlyReason | null,
): string | null {
  if (origin.kind === "saved") {
    return `Saved review from ${formatTimestampDay(origin.completedAt)}. The engine did not run again.`;
  }
  return origin.saving
    ? `Review finished. ${describeSaving(origin.saving, tabReason)}`
    : null;
}

export function describeUnusable(unusable: UnusableReview): string {
  switch (unusable.status) {
    case "outdated":
      return `This game was reviewed on ${formatTimestampDay(unusable.completedAt)} with an earlier engine setup. Analyze it again for a current review.`;
    case "evicted":
      return `The engine data from ${formatTimestampDay(unusable.completedAt)} was removed to save space. Analyze the game again to see its review.`;
    case "damaged":
      return "The saved review was damaged and has been discarded. Analyze the game again to rebuild it.";
    case "unavailable":
      return "Chessed could not check for a saved review of this game. Reload the page to try again, or analyze the game now.";
  }
}
