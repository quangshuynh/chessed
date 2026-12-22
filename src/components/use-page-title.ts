import { useEffect } from "react";

/**
 * Names the browser tab after an open game. Only the browser knows the
 * reader's games, so the server cannot do this.
 */
export function usePageTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    const shown = `${title} | Chessed`;
    document.title = shown;
    return () => {
      // The next page may have brought its own title already.
      if (document.title === shown) document.title = before;
    };
  }, [title]);
}
