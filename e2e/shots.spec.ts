import { test, expect } from "@playwright/test";
const GATE = "http://127.0.0.1:4401";
test("pictures", async ({ page }) => {
  for (const caller of ["acme", "borealis", "pale", ""]) {
    await fetch(`${GATE}/__caller/${caller}`);
    for (const [w, h] of [[1280, 800], [390, 700]] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const view of ["overview", "visuals"]) {
        if (view === "visuals" && w === 390) continue;
        await page.goto(`/app/eng_demo/2026-10/${view}/`);
        await expect(page.locator("main h1")).toBeVisible();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `shots/${caller || "none"}-${view}-${w}.png` });
      }
    }
  }
  await fetch(`${GATE}/__caller/`);
});
