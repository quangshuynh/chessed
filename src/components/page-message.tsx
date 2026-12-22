import type { ReactNode } from "react";

import styles from "./page-message.module.css";

/** Another tab may hold the storage, so nothing says the games are gone. */
export function UnreachableLibrary() {
  return (
    <PageMessage tone="problem">
      Your saved games cannot be reached right now. Close other Chessed tabs and
      reload this page.
    </PageMessage>
  );
}

/** A page that has nothing to show yet, or nothing to show at all. */
export function PageMessage({
  tone = "waiting",
  children,
  actions,
}: {
  tone?: "waiting" | "missing" | "problem";
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className={styles.message} data-tone={tone}>
      {tone === "missing" ? (
        <h1>{children}</h1>
      ) : (
        <p role={tone === "waiting" ? "status" : "alert"}>{children}</p>
      )}
      {actions && <div>{actions}</div>}
    </main>
  );
}
