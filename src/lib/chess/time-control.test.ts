import { describe, expect, it } from "vitest";

import { describeTimeControl, timeClassOf } from "./time-control";

describe("time class", () => {
  // Expected game length is base time plus forty increments.
  it.each([
    ["60", "bullet"],
    ["120+1", "bullet"],
    ["179", "bullet"],
    ["180", "blitz"],
    ["180+2", "blitz"],
    ["60+3", "blitz"],
    ["599", "blitz"],
    ["600", "rapid"],
    ["300+8", "rapid"],
    ["1800", "rapid"],
    ["3600", "classical"],
    ["5400+30", "classical"],
    ["40/7200:20/3600:900+30", "classical"],
    ["1/86400", "correspondence"],
    ["1/259200", "correspondence"],
  ])("classifies %s as %s", (control, expected) => {
    expect(timeClassOf({ timeControl: control })).toBe(expected);
  });

  it.each(["", "-", "?", "abc", "0", undefined])(
    "does not guess a class for %j",
    (control) => {
      expect(timeClassOf({ timeControl: control })).toBeNull();
    },
  );

  it("prefers the class the source published", () => {
    expect(timeClassOf({ timeControl: "600", timeClass: "blitz" })).toBe(
      "blitz",
    );
    expect(timeClassOf({ timeClass: "daily" })).toBe("correspondence");
    expect(timeClassOf({ timeControl: "600", timeClass: "mystery" })).toBe(
      "rapid",
    );
  });
});

describe("time control wording", () => {
  it.each([
    ["600", "10 min"],
    ["180+2", "3+2"],
    ["30", "30 sec"],
    ["15+1", "0:15+1"],
    ["90", "1:30"],
    ["90+1", "1:30+1"],
    ["1/86400", "1 day per move"],
    ["1/259200", "3 days per move"],
    ["40/7200:3600", "40/7200:3600"],
  ])("writes %s as %s", (control, expected) => {
    expect(describeTimeControl(control)).toBe(expected);
  });

  it.each([null, "", "-", "?"])("stays silent for %j", (control) => {
    expect(describeTimeControl(control)).toBeNull();
  });
});
