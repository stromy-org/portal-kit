/**
 * A page's own surface for the bar (ORG-PLAN-823; moved from the client dashboard's
 * reportTone, where it shipped in https://github.com/stromy-org/client-dashboard/pull/13).
 */
import { afterEach, describe, expect, test } from "vitest";

import { applySurfaceTone, clearSurfaceTone, surfaceTone } from "../src/index.ts";

afterEach(() => clearSurfaceTone());

describe("surfaceTone: only a plain opaque colour is kept", () => {
  test("a dark page gives a dark bar on the same colour", () => {
    expect(surfaceTone("rgb(3, 8, 14)")).toEqual({ color: "rgb(3, 8, 14)", tone: "dark" });
  });

  test("a light page gives a light bar", () => {
    expect(surfaceTone("rgb(250, 248, 244)")).toEqual({ color: "rgb(250, 248, 244)", tone: "light" });
    expect(surfaceTone("rgba(255, 255, 255, 1)")).toEqual({ color: "rgb(255, 255, 255)", tone: "light" });
  });

  test("a transparent or partly transparent page keeps the tenant bar", () => {
    expect(surfaceTone("rgba(0, 0, 0, 0)")).toBeNull();
    expect(surfaceTone("rgba(10, 10, 10, 0.5)")).toBeNull();
  });

  test("anything but three channel numbers is refused, never passed through", () => {
    for (const bad of [
      undefined,
      42,
      "",
      "red",
      "transparent",
      "#000000",
      "rgb(256, 0, 0)",
      "rgb(0, 0, 0); background: url(x)",
      "rgb(0,0,0)) url(https://example.invalid/",
      "var(--x)",
    ]) {
      expect(surfaceTone(bad)).toBeNull();
    }
  });
});

describe("applySurfaceTone", () => {
  test("sets the tone and the colour on the root, and a refused value clears them", () => {
    const root = document.documentElement;
    applySurfaceTone("rgb(3, 8, 14)");
    expect(root.getAttribute("data-pk-tone")).toBe("dark");
    expect(root.style.getPropertyValue("--pk-tone-bg")).toBe("rgb(3, 8, 14)");
    applySurfaceTone("rgba(0, 0, 0, 0)");
    expect(root.hasAttribute("data-pk-tone")).toBe(false);
    expect(root.style.getPropertyValue("--pk-tone-bg")).toBe("");
  });
});
