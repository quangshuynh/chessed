"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { formatBytes, plural } from "@/components/format";
import {
  describeStorageProblem,
  useBrowserLibrary,
  useLibraryListing,
  usePreferences,
} from "@/components/library/use-library";
import { getGameLibrary } from "@/lib/library/browser-library";
import {
  libraryUsage,
  type GameLibrary,
  type LibraryListing,
} from "@/lib/library/game-library";
import { updatePreferences } from "@/lib/settings/preferences";

import { clearHistory } from "./clear-history";
import styles from "./settings-page.module.css";
import { useStoragePersistence } from "./use-storage-persistence";

/** What an action led to, shown where it was started. */
type Outcome = { text: string; tone: "done" | "refused" | "failed" };

export function SettingsPage({ library: provided }: { library?: GameLibrary }) {
  const library = useBrowserLibrary(provided, getGameLibrary);
  const listing = useLibraryListing(library);
  const preferences = usePreferences();
  const problem = listing && describeStorageProblem(listing);

  return (
    <main className={styles.page}>
      <h1>Settings</h1>
      <section>
        <h2>Saved games</h2>
        <div className={styles.rows}>
          {problem ? (
            <p className="notice">{problem}</p>
          ) : (
            <>
              <Switch
                name="Save games on this device"
                checked={preferences.saveGames}
                onChange={(saveGames) => updatePreferences({ saveGames })}
              >
                {preferences.saveGames
                  ? "Games, reviews and practice results stay in this browser, so you can return to them without analyzing again."
                  : "Games you open now are gone once you reload or close this tab. Games saved earlier stay."}
              </Switch>
              {library && <Usage library={library} listing={listing} />}
              <Protection />
            </>
          )}
          {library && listing && (
            <Removal library={library} listing={listing} />
          )}
        </div>
      </section>
      <section>
        <h2>Practice and sound</h2>
        <div className={styles.rows}>
          <Switch
            name="Practice inaccuracies too"
            checked={preferences.practiceInaccuracies}
            onChange={(practiceInaccuracies) =>
              updatePreferences({ practiceInaccuracies })
            }
          >
            Otherwise only mistakes, misses and blunders become exercises.
          </Switch>
          <Switch
            name="Play move sounds"
            checked={preferences.moveSounds}
            onChange={(moveSounds) => updatePreferences({ moveSounds })}
          >
            While you go through a review or practice.
          </Switch>
        </div>
      </section>
      <section>
        <h2>Privacy</h2>
        <div className={styles.prose}>
          <p>
            Chessed has no accounts, advertising or tracking. Stockfish runs in
            your browser, so your games and their analysis are not sent
            anywhere.
          </p>
          <p>
            Looking up a Chess.com username is the exception. Chessed’s server
            then asks Chess.com for that player’s public games, and for the
            pictures of both players once you open one of them. Names in a PGN
            you paste are never looked up.
          </p>
        </div>
      </section>
    </main>
  );
}

/** One line of settings: what it is about, and what to do about it. */
function Row({
  title,
  description,
  outcome,
  children,
}: {
  title: string;
  description: ReactNode;
  outcome?: Outcome | null;
  children?: ReactNode;
}) {
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  // The control that led here is often gone by now, and its focus with it.
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);
  return (
    <div className={styles.row}>
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
        {outcome && (
          <p
            ref={outcomeRef}
            className={styles.outcome}
            data-tone={outcome.tone}
            role={outcome.tone === "failed" ? "alert" : "status"}
            tabIndex={-1}
          >
            {outcome.text}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function Switch({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={styles.row}>
      <div>
        <label htmlFor={id}>{name}</label>
        <p id={`${id}-about`}>{children}</p>
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className={styles.switch}
        checked={checked}
        aria-describedby={`${id}-about`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

function Usage({
  library: { limits },
  listing,
}: {
  library: GameLibrary;
  listing: LibraryListing | null;
}) {
  const usage = listing && libraryUsage(listing.entries);
  const lines: [name: string, used: string | undefined, limit: string][] = [
    ["Games", usage?.games.toLocaleString(), limits.maxGames.toLocaleString()],
    [
      "Complete reviews",
      usage?.reviews.toLocaleString(),
      limits.maxReviews.toLocaleString(),
    ],
    [
      "Analysis data",
      usage ? formatBytes(usage.evidenceBytes) : undefined,
      formatBytes(limits.maxEvidenceBytes),
    ],
  ];
  return (
    <div className={styles.usage}>
      <dl>
        {lines.map(([name, used = "…", limit]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <strong>{used}</strong> of {limit}
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Games are never removed to make room. When these limits leave none for
        another review, the analysis of the game you opened longest ago goes
        first, unless it is a favorite. Its accuracy and practice results stay.
      </p>
    </div>
  );
}

function Protection() {
  const [persistence, protect] = useStoragePersistence();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  if (persistence === "unknown") return null;

  async function ask() {
    setOutcome(
      (await protect())
        ? { text: "Your saved games are protected now.", tone: "done" }
        : {
            text: "The browser did not agree for now. Some do once you have used a site for a while.",
            tone: "refused",
          },
    );
  }
  return (
    <Row
      title="When the device runs low on space"
      description={
        persistence === "protected"
          ? "Your browser has agreed to keep what Chessed stores."
          : "Browsers may delete everything a site has stored. Safari also does after seven days of use without a visit. You can ask yours to make an exception."
      }
      outcome={outcome}
    >
      {persistence === "deletable" && (
        <button type="button" className="button" onClick={() => void ask()}>
          Ask the browser
        </button>
      )}
    </Row>
  );
}

function Removal({
  library,
  listing: { entries, problem, unreadable },
}: {
  library: GameLibrary;
  listing: LibraryListing;
}) {
  // Games out of reach would survive, and this must not claim otherwise.
  if (problem !== null && problem !== "unsupported") return null;
  const { evidenceBytes, reviews } = libraryUsage(entries);
  const games = entries.length + unreadable.length;
  return (
    <>
      <Irreversible
        title="Free up space"
        description="Removes what Stockfish found. Accuracy and practice results stay, but opening a review again needs a new analysis."
        offered={evidenceBytes > 0}
        action={`Remove ${formatBytes(evidenceBytes)}`}
        question={`Remove the analysis of ${plural(reviews, "game")}? ${
          reviews === 1 ? "It has" : "Each has"
        } to be analyzed again before its review opens.`}
        confirm="Remove the analysis"
        keep="Keep it"
        onConfirm={() =>
          library.clearEvidence().then(
            () => ({ text: "Analysis data was removed.", tone: "done" }),
            () => ({
              text: "It could not be removed. Try again.",
              tone: "failed",
            }),
          )
        }
      />
      <Irreversible
        title="Start over"
        description="Removes every game with its review and practice results from this browser. Your settings stay."
        offered={games > 0}
        action="Remove all games"
        question={
          games === 1
            ? "Remove the only saved game with its review and practice results? This cannot be undone."
            : `Remove all ${games.toLocaleString()} games with their reviews and practice results? This cannot be undone.`
        }
        confirm={`Remove ${plural(games, "game")}`}
        keep={games === 1 ? "Keep it" : "Keep them"}
        onConfirm={() =>
          clearHistory(library).then(
            () => ({ text: "All saved games were removed.", tone: "done" }),
            () => ({
              text: "The games could not be removed. Reload this page and try again.",
              tone: "failed",
            }),
          )
        }
      />
    </>
  );
}

/** Something that cannot be taken back, so it takes a second answer. */
function Irreversible({
  title,
  description,
  offered,
  action,
  question,
  confirm,
  keep,
  onConfirm,
}: {
  title: string;
  description: string;
  /** Where there is nothing to remove, only an outcome is left to show. */
  offered: boolean;
  action: string;
  question: string;
  confirm: string;
  keep: string;
  onConfirm: () => Promise<Outcome>;
}) {
  const [asking, setAsking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  function showQuestion(shown: boolean) {
    flushSync(() => setAsking(shown));
    (shown ? keepRef : actionRef).current?.focus();
  }
  async function proceed() {
    setOutcome(await onConfirm());
    setAsking(false);
  }

  if (asking) {
    return (
      <div
        className={styles.question}
        role="group"
        aria-labelledby={questionId}
      >
        <p id={questionId}>{question}</p>
        <button
          type="button"
          className="button button-danger"
          onClick={() => void proceed()}
        >
          {confirm}
        </button>
        <button
          ref={keepRef}
          type="button"
          className="button"
          onClick={() => showQuestion(false)}
        >
          {keep}
        </button>
      </div>
    );
  }
  if (!offered && !outcome) return null;
  return (
    <Row title={title} description={description} outcome={outcome}>
      {offered && (
        <button
          ref={actionRef}
          type="button"
          className="button"
          onClick={() => showQuestion(true)}
        >
          {action}
        </button>
      )}
    </Row>
  );
}
