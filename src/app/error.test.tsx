// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import ErrorPage from "./error";
import NotFound from "./not-found";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

afterEach(cleanup);

it("offers to try a crashed page again, or to go on without it", () => {
  const retry = vi.fn();
  render(<ErrorPage retry={retry} />);
  expect(
    within(screen.getByRole("alert")).getByRole("heading", { level: 1 })
      .textContent,
  ).toBe("This page stopped working");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
  expect(
    screen
      .getByRole("link", { name: "Go to your library" })
      .getAttribute("href"),
  ).toBe("/library");
});

it("leads on from an address without a page", () => {
  render(<NotFound />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(
    /no page/,
  );
  expect(
    screen.getAllByRole("link").map((link) => link.getAttribute("href")),
  ).toEqual(["/", "/library"]);
});
