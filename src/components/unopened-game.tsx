import Link from "next/link";

import type { OpenedGame } from "@/lib/library/open-game";

import { PageMessage } from "./page-message";

const REASONS: Record<Exclude<OpenedGame["status"], "found">, string> = {
  missing:
    "Review session not found. The game may have been removed, or it was opened in another browser.",
  unreadable: "Stored PGN could not be parsed.",
  unavailable:
    "Your saved games cannot be reached right now, so this one may still exist. Close other Chessed tabs and reload this page, or open the game again.",
};

/** What a link leads to when its game cannot be shown. */
export function UnopenedGame({ reason }: { reason: keyof typeof REASONS }) {
  return (
    <PageMessage
      tone="problem"
      actions={
        <>
          <Link href="/" className="button button-primary">
            Open a game
          </Link>
          <Link href="/library" className="button">
            Go to your library
          </Link>
        </>
      }
    >
      {REASONS[reason]}
    </PageMessage>
  );
}
