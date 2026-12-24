import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { sha256Hex } from "./sha256";

const reference = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

describe("sha256Hex", () => {
  it("matches the published FIPS 180-4 vectors", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it.each([54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000])(
    "pads a %i-byte message correctly",
    (length) => {
      const message = "a".repeat(length);
      expect(sha256Hex(message)).toBe(reference(message));
    },
  );

  it("hashes text as UTF-8, including astral characters", () => {
    for (const message of ["Đinh Lê", "Møller–Müller", "棋手", "♟️ 🏁"]) {
      expect(sha256Hex(message)).toBe(reference(message));
    }
  });
});
