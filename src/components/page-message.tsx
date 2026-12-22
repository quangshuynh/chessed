import type { ReactNode } from "react";

import styles from "./page-message.module.css";

/** Stands in for a page while what it shows is being fetched. */
export function PageWait({ children }: { children: ReactNode }) {
  return (
    <main className={styles.page} data-waiting="">
      <p role="status">{children}</p>
    </main>
  );
}

/** A page with nothing to show: what happened, and where to go from here. */
export function PageMessage({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className={styles.page}>
      <div role="alert">
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </main>
  );
}

/** Another tab may hold the storage, so nothing says the games are gone. */
export function UnreachableLibrary() {
  return (
    <PageMessage title="Your saved games cannot be reached">
      Close other Chessed tabs and reload this page.
    </PageMessage>
  );
}
