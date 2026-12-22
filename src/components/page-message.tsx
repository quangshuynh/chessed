import type { ReactNode } from "react";

import styles from "./page-message.module.css";

/** A page that has nothing to show yet, or nothing to show at all. */
export function PageMessage({
  tone = "waiting",
  children,
  actions,
}: {
  tone?: "waiting" | "problem";
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className={styles.message} data-tone={tone}>
      <p role={tone === "waiting" ? "status" : "alert"}>{children}</p>
      {actions && <div>{actions}</div>}
    </main>
  );
}
