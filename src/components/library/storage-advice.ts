import type { StorageUnavailableReason } from "@/lib/library/storage";

/** What the reader can do about saved games that cannot be reached. */
export function storageAdvice(problem: StorageUnavailableReason): string {
  switch (problem) {
    case "unsupported":
      return "This browser does not let Chessed store anything.";
    case "blocked":
      return "Your browser is set to keep this site from storing anything. Allow it to, then reload this page.";
    case "newer-version":
      return "A newer version of Chessed has opened them already. Reload this page to get that version here too.";
    case "timeout":
      return "Another tab may be holding on to them. Close other Chessed tabs, then reload this page.";
    case "failed":
      return "Reload this page to try again.";
  }
}
