import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";

import { decodePgnFile, splitPgn } from "@/lib/chess/pgn-collection";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import { toImportPayload } from "@/lib/sources/chesscom/import-payload";
import { lookUpGames } from "@/lib/sources/chesscom/look-up-games";

import { describeOpeningProblem } from "./describe-opening-problem";
import styles from "./home-page.module.css";
import { toFoundGames, type FoundGames } from "./use-found-games";

/** Thousands of games, yet still read in a moment. */
const MAX_FILE_MEGABYTES = 10;

const now = () => new Date().toISOString();

function Problem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className={styles.problem} role="alert">
      {children}
    </p>
  );
}

/** Looks up a player's recent public games on Chess.com. */
export function ChessComSearch({
  suggestion,
  onFound,
}: {
  /** Filled in for the reader, never looked up without being asked to. */
  suggestion: string;
  onFound: (found: FoundGames | null) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [quietPlayer, setQuietPlayer] = useState<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestRef.current?.abort();
    setProblem(null);
    setQuietPlayer(null);
    const username = (typed ?? suggestion).trim();
    if (!username) {
      setSearching(false);
      setProblem("Enter a Chess.com username.");
      return;
    }
    const request = new AbortController();
    requestRef.current = request;
    setSearching(true);
    try {
      const { games } = await lookUpGames(username, request.signal);
      if (request.signal.aborted) return;
      const payloads = games.flatMap((game) => {
        const payload = toImportPayload(game, { username, now: now() });
        return payload ? [payload] : [];
      });
      const [newest] = games;
      if (payloads.length === 0) {
        setQuietPlayer(username);
        onFound(null);
      } else {
        const name = newest.playerColor
          ? newest[newest.playerColor].username
          : username;
        onFound({
          title: `Recent games of ${name}`,
          username,
          games: toFoundGames(payloads),
          withoutMoves: games.length - payloads.length,
        });
      }
      setSearching(false);
    } catch (error) {
      if (request.signal.aborted) return;
      setSearching(false);
      setProblem(
        error instanceof Error ? error.message : "The games were not found.",
      );
    }
  }

  return (
    <form className={styles.source} onSubmit={search} noValidate>
      <label htmlFor={`${id}-name`}>Chess.com username</label>
      <div className={styles.fields}>
        <input
          id={`${id}-name`}
          className="field"
          type="text"
          value={typed ?? suggestion}
          onChange={(event) => setTyped(event.target.value)}
          aria-invalid={problem !== null}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        <button type="submit" className="button button-primary">
          {searching ? "Finding…" : "Find games"}
        </button>
      </div>
      {problem !== null && <Problem id={`${id}-problem`}>{problem}</Problem>}
      {quietPlayer !== null && (
        <p className={styles.remark} role="status">
          {quietPlayer} has no recent public games on Chess.com.
        </p>
      )}
    </form>
  );
}

/** Opens a pasted game or a PGN file; several games become a list. */
export function PgnImport({
  onFound,
  onOpen,
}: {
  onFound: (found: FoundGames) => void;
  onOpen: (payload: ReviewSessionPayload) => Promise<void>;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function read(pgn: string, origin: string) {
    setProblem(null);
    const payloads = splitPgn(pgn).map((game) => ({
      source: "manual-pgn" as const,
      pgn: game,
      createdAt: now(),
    }));
    if (payloads.length > 1) {
      onFound({
        title: `${payloads.length} games in ${origin}`,
        username: null,
        games: toFoundGames(payloads),
        withoutMoves: 0,
      });
      return;
    }
    const [payload = { source: "manual-pgn", pgn, createdAt: now() }] =
      payloads;
    await onOpen(payload).catch((error: unknown) =>
      setProblem(describeOpeningProblem(error)),
    );
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const [file] = event.target.files ?? [];
    if (!file) return;
    if (file.size > MAX_FILE_MEGABYTES * 1024 * 1024) {
      setProblem(
        `${file.name} is larger than ${MAX_FILE_MEGABYTES} MB. Split it into smaller files, or paste the game you want.`,
      );
    } else {
      await file.arrayBuffer().then(
        (bytes) => read(decodePgnFile(bytes), file.name),
        () => setProblem(`${file.name} could not be read. Try again.`),
      );
    }
    // Choosing the same file again should read it again.
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <form
      className={styles.source}
      onSubmit={(event) => {
        event.preventDefault();
        void read(text, "this PGN");
      }}
    >
      <div className={styles.labels}>
        <label htmlFor={`${id}-pgn`}>Or paste a PGN</label>
        <button
          type="button"
          className="text-link"
          onClick={() => fileRef.current?.click()}
        >
          Choose a file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".pgn,.txt,application/x-chess-pgn,text/plain"
          hidden
          onChange={(event) => void readFile(event)}
        />
      </div>
      <div className={styles.fields}>
        <textarea
          id={`${id}-pgn`}
          className="field"
          rows={2}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-invalid={problem !== null}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          spellCheck={false}
        />
        <button type="submit" className="button">
          Open PGN in review
        </button>
      </div>
      {problem !== null && <Problem id={`${id}-problem`}>{problem}</Problem>}
    </form>
  );
}
