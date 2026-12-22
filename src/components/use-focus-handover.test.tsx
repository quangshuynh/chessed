// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { useFocusHandover } from "./use-focus-handover";

afterEach(cleanup);

function Example({
  control,
  successor = true,
}: {
  control: boolean;
  successor?: boolean;
}) {
  const successorRef = useRef<HTMLButtonElement>(null);
  const handover = useFocusHandover(() => successorRef.current);
  return (
    <>
      <div {...handover}>
        {control && <button type="button">Control</button>}
        {successor && (
          <button ref={successorRef} type="button">
            Successor
          </button>
        )}
      </div>
      <button type="button">Elsewhere</button>
    </>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const focused = () => document.activeElement?.textContent ?? null;

describe("focus on a control that goes away", () => {
  it("moves on to the successor", () => {
    const { rerender } = render(<Example control />);
    button("Control").focus();
    rerender(<Example control />);
    expect(focused()).toBe("Control");
    rerender(<Example control={false} />);
    expect(focused()).toBe("Successor");
  });

  it("waits for a successor that comes later", () => {
    const { rerender } = render(<Example control successor={false} />);
    button("Control").focus();
    rerender(<Example control={false} successor={false} />);
    expect(document.activeElement).toBe(document.body);
    rerender(<Example control={false} />);
    expect(focused()).toBe("Successor");
  });

  it("is left alone when the reader had already moved on", () => {
    const { rerender } = render(<Example control />);
    button("Control").focus();
    button("Elsewhere").focus();
    rerender(<Example control={false} />);
    expect(focused()).toBe("Elsewhere");

    rerender(<Example control />);
    button("Control").focus();
    button("Control").blur();
    rerender(<Example control={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("is not taken from whoever got it meanwhile", () => {
    const { rerender } = render(<Example control successor={false} />);
    button("Control").focus();
    rerender(<Example control={false} successor={false} />);
    button("Elsewhere").focus();
    rerender(<Example control={false} />);
    expect(focused()).toBe("Elsewhere");
    button("Elsewhere").blur();
    rerender(<Example control={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("moves on even while another window is in front", () => {
    const { rerender } = render(<Example control />);
    button("Control").focus();
    // The document still names the control as its active element.
    fireEvent.blur(button("Control"));
    rerender(<Example control={false} />);
    expect(focused()).toBe("Successor");
  });
});
