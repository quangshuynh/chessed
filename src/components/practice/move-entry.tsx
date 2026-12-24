import { useState, type FormEvent, type Ref } from "react";

import { parseMoveText, type BoardMove } from "@/lib/chess/board-moves";

import styles from "./practice.module.css";

/** Playing by typing, for anyone who would rather not use the board. */
export function MoveEntry({
  fen,
  inputRef,
  problemId,
  onRefuse,
  onMove,
}: {
  fen: string;
  inputRef: Ref<HTMLInputElement>;
  /** Where the page explains why the last text was refused, while it does. */
  problemId: string | undefined;
  /** A text that is no move here, or null once it has been changed. */
  onRefuse: (text: string | null) => void;
  onMove: (move: BoardMove) => void;
}) {
  const [text, setText] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const typed = text.trim();
    if (!typed) return;
    const move = parseMoveText(fen, typed);
    if (!move) {
      onRefuse(typed);
      return;
    }
    setText("");
    onMove(move);
  }

  return (
    <form className={styles.entry} onSubmit={submit}>
      <input
        ref={inputRef}
        className="field"
        type="text"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onRefuse(null);
        }}
        placeholder="Type a move, like Nf3"
        aria-label="Your move"
        aria-invalid={problemId !== undefined}
        aria-describedby={problemId}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      <button type="submit" className="button">
        Play
      </button>
    </form>
  );
}
