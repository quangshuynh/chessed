import { expect, it } from "vitest";

import { cp, mate } from "@/test-support/review-fixtures";

import { formatEvaluation } from "./format-evaluation";

it.each([
  [cp(35), "+0.35"],
  [cp(5), "+0.05"],
  [cp(-142), "-1.42"],
  [cp(1234), "+12.34"],
  [cp(0), "0.00"],
  [mate(3), "M3"],
  [mate(-2), "-M2"],
])("writes a White-relative evaluation", (evaluation, expected) => {
  expect(formatEvaluation(evaluation)).toBe(expected);
});
