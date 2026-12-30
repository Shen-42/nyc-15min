import { expect, it } from "vitest";
import { rankText } from "./BoroughPicker";

it("never says better than 100%", () => {
  expect(rankText({ name: "Manhattan", borough: 97, city: 100 })).toBe("Better than 97% of Manhattan, 99% of NYC");
  expect(rankText({ borough: null, city: 100 })).toBe("Better than 99% of NYC");
});

it("says the Bronx", () => {
  expect(rankText({ name: "Bronx", borough: 70, city: 64 })).toBe("Better than 70% of the Bronx, 64% of NYC");
});
