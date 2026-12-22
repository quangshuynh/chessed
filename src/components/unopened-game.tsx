import Link from "next/link";

import type { OpenedGame } from "@/lib/library/open-game";

import { PageMessage } from "./page-message";

const REASONS: Record<
  Exclude<OpenedGame["status"], "found">,
  { title: string; text: string }
> = {
  missing: {
    title: "Game not found",
    text: "It may have been removed, or it was opened in another browser.",
  },
  unreadable: {
    title: "This game cannot be read",
    text: "What was saved of it is damaged. Open it again from its PGN.",
  },
  unavailable: {
    title: "Your saved games cannot be reached",
    text: "This one may still exist. Close other Chessed tabs and reload this page, or open the game again.",
  },
};

/** What a link leads to when its game cannot be shown. */
export function UnopenedGame({ reason }: { reason: keyof typeof REASONS }) {
  const { title, text } = REASONS[reason];
  return (
    <PageMessage
      title={title}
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
      {text}
    </PageMessage>
  );
}
