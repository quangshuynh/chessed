import { useId, useState, type FormEvent, type Ref } from "react";

import { parseMoveText, type BoardMove } from "@/lib/chess/board-moves";

import styles from "./practice.module.css";

/** Playing by typing, for anyone who would rather not use the board. */
export function MoveEntry({
  fen,
  disabled,
  inputRef,
  onMove,
}: {
  fen: string;
  disabled: boolean;
  inputRef: Ref<HTMLInputElement>;
  onMove: (move: BoardMove) => void;
}) {
  const errorId = useId();
  const [text, setText] = useState("");
  const [rejected, setRejected] = useState<{ fen: string; text: string }>();
  const problem = rejected?.fen === fen ? rejected.text : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const typed = text.trim();
    if (!typed || disabled) return;
    const move = parseMoveText(fen, typed);
    if (!move) {
      setRejected({ fen, text: typed });
      return;
    }
    setText("");
    setRejected(undefined);
    onMove(move);
  }

  return (
    <form className={styles.entry} onSubmit={submit}>
      <input
        ref={inputRef}
        className="field"
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Type a move, like Nf3"
        aria-label="Your move"
        aria-invalid={problem !== null}
        aria-describedby={problem === null ? undefined : errorId}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      <button type="submit" className="button" disabled={disabled}>
        Play
      </button>
      {problem !== null && (
        <p id={errorId} className={styles.entryError} role="alert">
          “{problem}” is not a legal move here, or it fits more than one piece.
          Write it like Nf3, Nbd7, or g1f3.
        </p>
      )}
    </form>
  );
}
