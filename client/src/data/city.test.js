import { describe, expect, it } from "vitest";
import { BOROUGHS, boroughAt, boroughNear, boxesOverlap, isInCityLimits } from "./city";

describe("the five boroughs (card 15)", () => {
  it("finds the borough a spot is in", () => {
    expect(boroughAt([40.758, -73.9855]).name).toBe("Manhattan"); // Times Square
    expect(boroughAt([40.6782, -73.9442]).name).toBe("Brooklyn"); // Crown Heights
    expect(boroughAt([40.759, -73.8303]).name).toBe("Queens"); // Flushing
    expect(boroughAt([40.8448, -73.8648]).name).toBe("Bronx"); // Parkchester
    expect(boroughAt([40.5795, -74.1502]).name).toBe("Staten Island"); // New Springville
  });

  it("leaves out the rivers and New Jersey", () => {
    expect(boroughAt([40.706, -73.996])).toBe(null); // East River under the Brooklyn Bridge
    expect(boroughAt([40.7178, -74.0431])).toBe(null); // Jersey City
  });

  it("names the closest borough for a map whose middle is on water or outside the city", () => {
    expect(boroughNear([40.689, -74.154]).name).toBe("Staten Island"); // Newark Bay
    expect(boroughNear([40.55, -74.02]).name).toBe("Brooklyn"); // off Coney Island
    expect(boroughNear([40.759, -73.8303]).name).toBe("Queens"); // on land, the borough itself
  });

  it("counts the rivers inside the city's limits, but not New Jersey", () => {
    expect(isInCityLimits([40.706, -73.996])).toBe(true); // East River under the Brooklyn Bridge
    expect(isInCityLimits([40.758, -73.9855])).toBe(true); // Times Square
    expect(isInCityLimits([40.7178, -74.0431])).toBe(false); // Jersey City
  });

  it("knows which boroughs a view overlaps", () => {
    const midtown = [
      [40.75, -74.0],
      [40.77, -73.97],
    ];
    const overlapping = BOROUGHS.filter((b) => boxesOverlap(b.allBounds, midtown)).map((b) => b.name);
    expect(overlapping).toContain("Manhattan");
    expect(overlapping).not.toContain("Staten Island");
  });
});
