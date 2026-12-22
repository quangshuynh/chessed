import styles from "./favorite-button.module.css";

export function FavoriteButton({
  favorite,
  gameName,
  onChange,
}: {
  favorite: boolean;
  /** Tells buttons in a list apart, such as `Alice vs Bob`. */
  gameName: string;
  onChange: (favorite: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`button button-quiet ${styles.favorite}`}
      aria-pressed={favorite}
      aria-label={`Favorite ${gameName}`}
      title={favorite ? "Remove from favorites" : "Add to favorites"}
      onClick={() => onChange(!favorite)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 3 1.1-6.1L3.2 9.6l6.1-.8z" />
      </svg>
    </button>
  );
}
