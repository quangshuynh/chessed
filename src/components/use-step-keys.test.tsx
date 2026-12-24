// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useStepKeys } from "./use-step-keys";

afterEach(cleanup);

function renderKeys() {
  const onStep = vi.fn<(step: -1 | 1) => void>();
  function Example({ onStep }: { onStep: (step: -1 | 1) => void }) {
    useStepKeys(onStep);
    return null;
  }
  const view = render(<Example onStep={(step) => onStep(step)} />);
  return {
    onStep,
    unmount: view.unmount,
    rerender: () => view.rerender(<Example onStep={(step) => onStep(step)} />),
  };
}

const press = (key: string, repeat = false) =>
  fireEvent.keyDown(window, { key, repeat });
const nextFrame = () =>
  act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

it("steps at once for every press", () => {
  const { onStep } = renderKeys();
  press("ArrowRight");
  press("ArrowRight");
  press("ArrowLeft");
  expect(onStep.mock.calls).toEqual([[1], [1], [-1]]);
  expect(press("ArrowRight")).toBe(false);
  expect(press("ArrowDown")).toBe(true);
});

it("steps once per frame, however fast a held key repeats", async () => {
  const { onStep, rerender } = renderKeys();
  press("ArrowRight");
  for (let repeat = 0; repeat < 20; repeat += 1) {
    // Even the repeats that do not count must not scroll the page.
    expect(press("ArrowRight", true)).toBe(false);
    rerender();
  }
  expect(onStep).toHaveBeenCalledTimes(1);
  await nextFrame();
  expect(onStep).toHaveBeenCalledTimes(2);
  press("ArrowRight", true);
  await nextFrame();
  expect(onStep).toHaveBeenCalledTimes(3);
});

it("is quiet once the page is gone", async () => {
  const { onStep, unmount } = renderKeys();
  press("ArrowRight", true);
  unmount();
  await nextFrame();
  press("ArrowRight");
  expect(onStep).not.toHaveBeenCalled();
});
