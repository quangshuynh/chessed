// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteNav } from "./site-nav";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

afterEach(cleanup);

describe("site navigation", () => {
  it.each([
    ["/", null],
    ["/library", "Library"],
    ["/practice", "Practice"],
    ["/practice/0123abcd", "Practice"],
    ["/practices", null],
    ["/settings", "Settings"],
    ["/review/0123abcd", null],
  ])("marks where %s belongs", (path, current) => {
    pathname.current = path;
    render(<SiteNav />);
    expect(
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("aria-current") === "page")
        .map((link) => link.textContent),
    ).toEqual(current ? [current] : []);
  });
});
