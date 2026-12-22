import Link from "next/link";

import type { OpenedGame } from "@/lib/library/open-game";

import { storageAdvice } from "./library/storage-advice";
import { PageMessage } from "./page-message";

type Unopened = Exclude<OpenedGame, { status: "found" }>;

function describe(opened: Unopened): { title: string; text: string } {
  switch (opened.status) {
    case "missing":
      return {
        title: "Game not found",
        text: "It may have been removed, or it was opened in another browser.",
      };
    case "unreadable":
      return {
        title: "This game cannot be read",
        text: "What was saved of it is damaged. Open it again from its PGN.",
      };
    case "unavailable":
      return {
        title: "Your saved games cannot be reached",
        text: `This one may still exist. ${storageAdvice(opened.problem)}`,
      };
  }
}

/** What a link leads to when its game cannot be shown. */
export function UnopenedGame({ opened }: { opened: Unopened }) {
  const { title, text } = describe(opened);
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
