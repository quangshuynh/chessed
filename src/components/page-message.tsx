import type { ReactNode } from "react";

import type { StorageUnavailableReason } from "@/lib/library/storage";

import { storageAdvice } from "./library/storage-advice";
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

/** Nothing here says that the games are gone, because nobody knows. */
export function UnreachableLibrary({
  problem,
}: {
  problem: StorageUnavailableReason;
}) {
  return (
    <PageMessage title="Your saved games cannot be reached">
      {storageAdvice(problem)}
    </PageMessage>
  );
}
