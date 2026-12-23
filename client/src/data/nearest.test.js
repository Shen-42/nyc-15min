import { expect, it } from "vitest";
import { listedPlaces, nearestPlaces } from "./nearest";

it("picks the nearest few of each category, whatever the order they come in", () => {
  const places = [
    { id: "a", category: "park", minutes: 9 },
    { id: "b", category: "park", minutes: 2 },
    { id: "c", category: "park", minutes: 5 },
    { id: "d", category: "park", minutes: 7 },
    { id: "e", category: "school", minutes: 12 },
  ];
  expect([...nearestPlaces(places)].sort()).toEqual(["park:b", "park:c", "park:d", "school:e"]);
});

it("lists a category's nearest open places, as the server does", () => {
  const places = [
    { id: "a", category: "park", minutes: 9 },
    { id: "b", category: "park", minutes: 2, status: "closed" },
    { id: "c", category: "park", minutes: 5, status: "unknown" },
    { id: "d", category: "park", minutes: 5, status: "open" },
    { id: "e", category: "school", minutes: 1 },
  ];
  expect(listedPlaces(places, "park", 2).map((p) => p.id)).toEqual(["c", "d"]);
  expect(listedPlaces(places, "park", 5).map((p) => p.id)).toEqual(["c", "d", "a"]);
});
