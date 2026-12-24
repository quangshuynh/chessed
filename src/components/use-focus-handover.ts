import { useEffect, useRef, type FocusEvent } from "react";

/**
 * When the control with the focus goes away, browsers start over at the top of
 * the page. This hands the focus to a successor instead, as soon as there is
 * one. Spread the result on an element around the controls that come and go.
 */
export function useFocusHandover(
  successor: () => HTMLElement | null | undefined,
) {
  const holderRef = useRef<Element | null>(null);

  // Any update can take the control away, so none is left out.
  useEffect(() => {
    if (!holderRef.current || holderRef.current.isConnected) return;
    if (document.activeElement === document.body) {
      // The page stays where the reader has it.
      successor()?.focus({ preventScroll: true });
    } else {
      holderRef.current = null;
    }
  });

  return {
    onFocus({ target }: FocusEvent) {
      holderRef.current = target;
    },
    onBlur({ target }: FocusEvent) {
      // A window in the background still remembers which control had the focus.
      if (document.activeElement !== target) holderRef.current = null;
    },
  };
}
