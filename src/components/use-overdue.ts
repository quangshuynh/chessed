import { useEffect, useState } from "react";

/** Whether something has been going on for longer than the given time. */
export function useOverdue(active: boolean, afterMs: number): boolean {
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setOverdue(true), afterMs);
    return () => {
      clearTimeout(timer);
      setOverdue(false);
    };
  }, [active, afterMs]);
  return active && overdue;
}
