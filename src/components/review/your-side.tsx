import { useId } from "react";

import type { PlayerColor } from "@/lib/review/move-quality";

import styles from "./your-side.module.css";

/**
 * A pasted game cannot tell who is reading it, and a game found by username
 * may have been looked up for the opponent, so the reader has the last word.
 */
export function YourSide({
  side,
  onChange,
}: {
  side: PlayerColor | null;
  onChange: (side: PlayerColor | null) => void;
}) {
  const id = useId();
  return (
    <span className={styles.side}>
      <label htmlFor={id}>Your side</label>
      <select
        id={id}
        className="field"
        value={side ?? ""}
        onChange={({ target }) =>
          onChange(target.value === "" ? null : (target.value as PlayerColor))
        }
      >
        <option value="">Neither</option>
        <option value="white">White</option>
        <option value="black">Black</option>
      </select>
    </span>
  );
}
