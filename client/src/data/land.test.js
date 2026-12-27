import { afterEach, expect, it, vi } from "vitest";
import { mapDataText } from "../errors";
import { loadLand } from "./land";

afterEach(() => vi.unstubAllGlobals());

it.each(["<html>", "{}", "null"])("says so when the outlines are %s (F25 in chaos/FAULTS.md)", async (body) => {
  vi.stubGlobal("fetch", async () => new Response(body));
  expect(await loadLand().then(() => null, mapDataText)).toBe("The map data couldn't be read. Try again in a minute.");
});
