import { expect, it } from "vitest";
import { formatMinutes } from "./format";

it("rounds, and is never under 1", () => {
  expect(formatMinutes(4.2)).toBe("4 min");
  expect(formatMinutes(0.2)).toBe("1 min");
});
