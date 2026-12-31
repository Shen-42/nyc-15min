import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PlaceMarkers from "./PlaceMarkers";

// The real marker needs a map, which needs a graphics card.
vi.mock("./MapMarker", () => ({ default: ({ tooltip }) => <p>{tooltip}</p> }));

afterEach(cleanup);

it("calls a place with no name what the panel calls it", () => {
  const park = { id: 1, category: "park", name: null, lat: 40.75, lng: -73.99, minutes: 7 };
  render(
    <PlaceMarkers
      places={[
        park,
        { ...park, id: 2, name: "Bryant Park" },
        { ...park, id: 3, category: "pharmacy", status: "unknown" },
      ]}
      chosen={null}
    />,
  );
  expect(screen.getByText("A park, 7 min")).toBeTruthy();
  expect(screen.getByText("Bryant Park, 7 min")).toBeTruthy();
  expect(screen.getByText("A pharmacy, 7 min, hours unknown")).toBeTruthy();
});
