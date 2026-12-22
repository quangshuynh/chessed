import { useId, useState, type ReactNode } from "react";

import {
  countFilters,
  LIBRARY_CHOICES,
  type LibraryQuery,
} from "@/lib/library/library-query";

import styles from "./library-filters.module.css";

type ChoiceName = keyof typeof LIBRARY_CHOICES;

const OPTIONS: {
  [Name in ChoiceName]: Record<LibraryQuery[Name], string>;
} = {
  side: { any: "Any", white: "White", black: "Black" },
  result: {
    any: "Any",
    won: "Won",
    lost: "Lost",
    drawn: "Drawn",
    unfinished: "No result",
  },
  timeClass: {
    any: "Any",
    bullet: "Bullet",
    blitz: "Blitz",
    rapid: "Rapid",
    classical: "Classical",
    correspondence: "Correspondence",
  },
  review: {
    any: "Any",
    reviewed: "Analyzed",
    unreviewed: "Not analyzed",
    practice: "Left to practice",
  },
  sort: {
    opened: "Last opened",
    added: "Last added",
    "played-newest": "Newest game",
    "played-oldest": "Oldest game",
    "practice-most": "Most to practice",
    "accuracy-lowest": "Lowest accuracy",
    player: "Player name",
  },
};

interface QueryControl {
  query: LibraryQuery;
  onChange: (change: Partial<LibraryQuery>) => void;
}

function Choice({
  name,
  query,
  onChange,
}: QueryControl & { name: ChoiceName }) {
  return (
    <select
      className="field"
      value={query[name]}
      onChange={(event) => onChange({ [name]: event.target.value })}
    >
      {LIBRARY_CHOICES[name].map((option) => (
        <option key={option} value={option}>
          {(OPTIONS[name] as Record<string, string>)[option]}
        </option>
      ))}
    </select>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function LibrarySort(control: QueryControl) {
  return (
    <label className={styles.sort}>
      <span>Sort by</span>
      <Choice name="sort" {...control} />
    </label>
  );
}

export function LibraryFilters(control: QueryControl) {
  const { query, onChange } = control;
  const moreId = useId();
  const [open, setOpen] = useState(false);
  // What a small screen folds away must not filter without being noticed.
  const folded = countFilters({ ...query, player: "" });

  const day = (name: "playedFrom" | "playedTo") => (
    <input
      className="field"
      type="date"
      value={query[name]}
      onChange={(event) => onChange({ [name]: event.target.value })}
    />
  );

  return (
    <form
      className={styles.filters}
      role="search"
      aria-label="Find saved games"
      onSubmit={(event) => event.preventDefault()}
    >
      <Field label="Player">
        <input
          className="field"
          type="search"
          value={query.player}
          placeholder="Any name"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange({ player: event.target.value })}
        />
      </Field>
      <button
        type="button"
        className={`button ${styles.toggle}`}
        aria-expanded={open}
        aria-controls={moreId}
        onClick={() => setOpen((shown) => !shown)}
      >
        {folded > 0 ? `Filters (${folded})` : "Filters"}
      </button>
      <div id={moreId} className={styles.more} data-open={open}>
        <Field label="Color">
          <Choice name="side" {...control} />
        </Field>
        <Field label="Result">
          <Choice name="result" {...control} />
        </Field>
        <Field label="Time control">
          <Choice name="timeClass" {...control} />
        </Field>
        <Field label="Analysis">
          <Choice name="review" {...control} />
        </Field>
        <Field label="Played from">{day("playedFrom")}</Field>
        <Field label="Played to">{day("playedTo")}</Field>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={query.favoritesOnly}
            onChange={(event) =>
              onChange({ favoritesOnly: event.target.checked })
            }
          />
          Favorites only
        </label>
      </div>
    </form>
  );
}
