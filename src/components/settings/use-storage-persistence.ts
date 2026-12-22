import { useEffect, useState } from "react";

/**
 * Whether the browser has agreed not to delete this site's data when space
 * runs low. "unknown" covers browsers that have no such agreement to offer.
 */
export type Persistence = "unknown" | "deletable" | "protected";

export function useStoragePersistence() {
  const [persistence, setPersistence] = useState<Persistence>("unknown");

  useEffect(() => {
    let active = true;
    const storage: StorageManager | undefined = navigator.storage;
    if (!storage?.persist) return;
    storage.persisted().then(
      (persisted) =>
        active && setPersistence(persisted ? "protected" : "deletable"),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  /** Some browsers show a question for this, so only a click may start it. */
  async function protect(): Promise<boolean> {
    const agreed = await navigator.storage.persist().catch(() => false);
    setPersistence(agreed ? "protected" : "deletable");
    return agreed;
  }
  return [persistence, protect] as const;
}
