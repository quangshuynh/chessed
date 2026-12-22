import { useCallback, useEffect, useEffectEvent, useRef } from "react";

import { reviewNavigationStep } from "./review/keyboard-navigation";

/**
 * A held key can repeat faster than a slow device draws, which would leave the
 * page further and further behind. So a repeat waits for the next frame, and
 * whatever else comes before that frame is dropped.
 */
export function useKeyPace() {
  const frameRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);
  return useCallback((event: { repeat: boolean }, work: () => void) => {
    if (!event.repeat) {
      work();
    } else if (!frameRef.current) {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = 0;
        work();
      });
    }
  }, []);
}

/**
 * Left and Right Arrow step through moves from anywhere on the page, except
 * where a control needs them for itself. Null leaves both keys alone.
 */
export function useStepKeys(onStep: ((step: -1 | 1) => void) | null): void {
  const listening = onStep !== null;
  const pace = useKeyPace();
  const stepOnce = useEffectEvent((step: -1 | 1) => onStep?.(step));

  useEffect(() => {
    if (!listening) return;
    function onKeyDown(event: KeyboardEvent) {
      const step = reviewNavigationStep(event);
      if (step === null) return;
      event.preventDefault();
      pace(event, () => stepOnce(step));
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listening, pace]);
}
