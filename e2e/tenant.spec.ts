/**
 * A tenant's theme in a real browser, under the shells' strict policy (ORG-PLAN-900 AC20).
 * The fake gatekeeper answers for one invented caller at a time; the page is the same build
 * for all of them. T1, in the `check` job: about 4 s in Chromium.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { TEST_TENANTS } from "../src/testkit/index.ts";
import { contrast } from "../src/theme/index.ts";
import { FIXTURES } from "./fixtures.ts";

const GATE = "http://127.0.0.1:4401";
const LOGIN = "https://login.microsoftonline.com";

async function as(caller: string) {
  expect((await fetch(`${GATE}/__caller/${caller}`)).status).toBe(204);
}
test.beforeEach(async () => {
  await fetch(`${GATE}/__scenario/ok`);
});
test.afterEach(() => as(""));

/** Every policy violation and every request outside the shell and its gatekeeper. */
async function watch(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:440[01]\/|data:)/.test(r.url())) problems.push(`request ${r.url()}`);
  });
  await page.exposeFunction("__pkViolation", (v: string) => problems.push(v));
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __pkViolation: (v: string) => void }).__pkViolation(`${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  return problems;
}

/** The hash of a caller's own light logo. */
const logoOf = (tenant: string) => (FIXTURES.tenants![tenant]!.theme as { logo: { light: { sha256: string } } }).logo.light.sha256;

async function open(page: Page, caller: string, view = "overview") {
  await as(caller);
  const response = await page.goto(`/app/eng_demo/2026-10/${view}/`);
  await expect(page.locator("main h1")).toBeVisible();
  return response!;
}
const token = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
/** The width of the page heading's text over its font size: which face drew it, whatever the machine. */
const ems = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const style = getComputedStyle(el);
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    return (range.getBoundingClientRect().width / el.textContent!.length - spacing) / Number.parseFloat(style.fontSize);
  });

test("tenant A asking for B is refused, and nothing of B reaches the page", async ({ page }) => {
  await open(page, "acme");
  const answers = await page.evaluate(
    async ([gate, hashes]) =>
      Promise.all(
        hashes.map(async (sha) => {
          const r = await fetch(`${gate}/portal/api/brand/files/${sha}?tenant=borealis`, { headers: { Authorization: "Bearer test-token" } });
          return `${r.status} ${await r.text()}`;
        }),
      ),
    [GATE, [...Object.keys(TEST_TENANTS.borealis!.files!), "0".repeat(64)]] as [string, string[]],
  );
  expect(new Set(answers)).toEqual(new Set(['403 {"error":"denied"}']));
  expect(await page.content()).not.toContain("Borealis");
});

test("tenant A sees A: colours, font, logo, square corners and device, under the policy as it was", async ({ page }) => {
  const problems = await watch(page);
  const response = await open(page, "acme");
  // The whole list: a tenant's fonts and logo needed no directive.
  expect(response.headers()["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
      `connect-src 'self' ${GATE} ${LOGIN}; base-uri 'none'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; manifest-src 'self'`,
  );
  const logo = page.locator("header.pk-bar").getByRole("img", { name: "Acme" });
  await expect(logo).toBeVisible();
  await expect(logo.locator("svg circle")).toHaveCSS("fill", /^url\("#pk-logo-\d+-g"\)$/);
  await expect(logo.locator("svg > rect")).toHaveCSS("fill", "rgb(22, 22, 26)"); // currentColor: the bar's ink
  await expect(page.locator(".pk-bar__mark")).toHaveCount(0);
  expect(await token(page, "--pk-primary")).toBe("#146665");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 253, 248)");
  // The test face draws every letter 1 em wide; the body has no file, so it keeps its fallback.
  await expect.poll(() => ems(page, "main h1")).toBeCloseTo(1, 1);
  expect(await ems(page, ".pk-panel__title")).toBeLessThan(0.7);
  for (const part of [".pk-panel", ".pk-bar button"]) await expect(page.locator(part).first()).toHaveCSS("border-top-left-radius", "0px");
  await expect(page.locator(".pk-chart rect[rx]").first()).toHaveCSS("rx", "0px");
  expect(await page.locator("main h1").evaluate((el) => getComputedStyle(el, "::after").height)).toBe("3px");
  expect(problems).toEqual([]);
});

test("a dark tenant: its PNG logo, its round corners, and every derived colour still legible", async ({ page }) => {
  const problems = await watch(page);
  await open(page, "borealis");
  const logo = page.locator("header.pk-bar").getByRole("img", { name: "Borealis" });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(page.locator(".pk-panel").first()).toHaveCSS("border-top-left-radius", "16px");
  await expect(page.locator("main h1")).toHaveCSS("border-left-width", "4px");
  await expect.poll(() => ems(page, ".pk-panel__title")).toBeCloseTo(0.7, 1);

  /** Tokens as painted over the tenant's surface. */
  const painted = await page.evaluate(() => {
    const paper = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const probe = document.body.appendChild(document.createElement("i"));
    const paint = (name: string) => {
      probe.style.setProperty("background-color", `var(${name})`);
      return getComputedStyle(probe).backgroundColor;
    };
    const surface = paint("--pk-surface");
    const names = ["surface", "canvas", "tint", "tint-strong", "rule", "sup", "opp", "mix", "sup-tint", "opp-tint", "mix-tint", "warn", "warn-tint", "accent", "ink", "muted"];
    for (let i = 0; i < 8; i++) names.push(`series-${i}`);
    const out: Record<string, string> = {};
    for (const name of names) {
      for (const colour of [surface, paint(`--pk-${name}`)]) {
        paper.fillStyle = colour;
        paper.fillRect(0, 0, 1, 1);
      }
      out[name] = `#${[...paper.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    }
    probe.remove();
    return out;
  });
  const on = (a: string, b: string) => contrast(painted[a]!, painted[b]!);
  expect(painted.surface).toBe("#10161d");
  // Text on every ground the kit derives.
  for (const ground of ["surface", "canvas", "tint", "tint-strong", "sup-tint", "opp-tint", "mix-tint", "warn-tint"]) {
    expect(on("ink", ground), `ink on ${ground}`).toBeGreaterThanOrEqual(4.5);
  }
  for (const ground of ["surface", "canvas", "tint"]) expect(on("muted", ground), `muted on ${ground}`).toBeGreaterThanOrEqual(4.5);
  expect(on("warn", "warn-tint")).toBeGreaterThanOrEqual(4.5);
  // Marks and the focus ring.
  for (const mark of ["accent", "sup", "opp", "mix", ...Array.from({ length: 8 }, (_, i) => `series-${i}`)]) {
    expect(on(mark, "surface"), mark).toBeGreaterThanOrEqual(3);
  }
  // A hairline shows at least as well as the kit's own does on white (ink at 14%: 1.32).
  expect(on("rule", "surface")).toBeGreaterThanOrEqual(1.32);

  await page.keyboard.press("Tab");
  await page.getByRole("link", { name: "Visuals" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Visuals" })).toBeVisible();
  await expect(page.locator("figure.pk-visual")).toHaveCount(6);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  expect(problems).toEqual([]);
});

test("a dark tenant with one colour for primary and accent: nothing is told apart by those two alone", async ({ page }) => {
  await open(page, "cinder", "interaction");
  await expect(page.locator(".pk-bar__tenant")).toHaveText("Cinder");
  const style = (selector: string, property: string) =>
    page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
  const channels = (rgb: string) => (rgb.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const between = (a: string, b: string) => Math.hypot(...channels(a).map((v, i) => v - channels(b)[i]!));
  expect(await token(page, "--pk-primary")).toBe(await token(page, "--pk-accent"));

  // Two lines of one chart, and their legend swatches.
  const first = await style("path.pk-line.pk-series-0", "stroke");
  expect(first).toBe("rgb(255, 178, 122)");
  expect(between(first, await style("path.pk-line.pk-series-1", "stroke"))).toBeGreaterThan(60);
  expect(between(await style("rect.pk-series-0", "fill"), await style("rect.pk-series-1", "fill"))).toBeGreaterThan(60);

  // The current view: an underline and more weight, not a colour.
  const [current, other] = ["[aria-current=page]", ":not([aria-current])"].map((which) => `.pk-bar__views a${which}`) as [string, string];
  expect(Number(await style(current, "font-weight"))).toBeGreaterThan(Number(await style(other, "font-weight")));
  expect(await style(other, "border-bottom-color")).toBe("rgba(0, 0, 0, 0)");

  // The focus ring is the button's own colour, so it stands off it by a gap of the surface.
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.className = "pk-button pk-button--primary";
    button.textContent = "Demo action";
    document.querySelector("main")!.prepend(button);
  });
  await page.locator("main button").first().focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Demo action");
  expect(await style("main button", "outline-color")).toBe(await style("main button", "background-color"));
  expect(await style("main button", "outline-width")).toBe("3px");
  expect(await style("main button", "outline-offset")).toBe("2px");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test("both tenants pass axe on a desktop and a phone, and the phone keeps the logo in one row", async ({ page }) => {
  for (const [caller, name] of [["acme", "Acme"], ["borealis", "Borealis"]] as const) {
    for (const [width, height] of [[1280, 800], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await open(page, caller, "evidence");
      await expect(page.locator("header.pk-bar").getByRole("img", { name })).toBeVisible();
      await expect(page.locator(".pk-panel[data-state=ready]")).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`), `${name} ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width}`).toBe(true);
    }
  }
});

test("a spanning caller sees neutral, and so does a tenant with no theme", async ({ page }) => {
  for (const caller of ["spanning", "plain"]) {
    await open(page, caller);
    await expect(page.locator(".pk-panel[data-state=ready]")).toBeVisible();
    expect(await token(page, "--pk-primary"), caller).toBe("#1f3a5f");
    expect(await token(page, "--pk-surface"), caller).toBe("#ffffff");
    await expect(page.locator("header.pk-bar .pk-bar__mark")).toBeVisible();
    await expect(page.locator(".pk-bar__tenant")).toHaveCount(0);
    // The corners the kit has always had.
    await expect(page.locator(".pk-panel").first()).toHaveCSS("border-top-left-radius", "10px");
    await expect(page.locator(".pk-bar button").first()).toHaveCSS("border-top-left-radius", "6px");
    await expect(page.locator(".pk-bar__mark")).toHaveCSS("border-top-left-radius", "3px");
    await expect(page.locator(".pk-chart rect[rx]").first()).toHaveCSS("rx", "2px");
    expect(await page.content()).not.toMatch(/Acme|Borealis/);
  }
});

test("a primary that only clears 3:1 still gives readable buttons and links", async ({ page }) => {
  await open(page, "faint", "evidence");
  await expect(page.locator(".pk-panel[data-state=ready]")).toBeVisible();
  const primary = await page.evaluate(() => {
    const button = document.querySelector("main")!.appendChild(document.createElement("button"));
    button.className = "pk-button pk-button--primary";
    button.textContent = "Demo action";
    const link = document.querySelector("main")!.appendChild(document.createElement("a"));
    link.href = "#demo";
    link.textContent = "Demo link";
    return getComputedStyle(button).backgroundColor;
  });
  expect(primary).toBe("rgb(232, 112, 42)");
  const axe = async () => (await new AxeBuilder({ page }).include("main").analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`);
  expect(await axe()).toEqual([]);
  await page.getByRole("button", { name: "Demo action" }).hover();
  expect(await axe()).toEqual([]);
});

for (const [caller, name, why] of [
  ["altered", "Altered", "whose bytes are not the file the theme names"],
  ["pale", "Pale", "that cannot be read on its bar"],
] as const) {
  test(`a logo ${why} gives way to the tenant's name in text`, async ({ page }) => {
    const answered = page.waitForResponse((r) => r.url().endsWith(logoOf(caller)));
    await open(page, caller);
    expect((await answered).status()).toBe(200);
    // Settled on the name, not still on its way to the logo; the rest of the theme stands.
    await expect(page.locator(".pk-bar__tenant")).toHaveAttribute("data-shows", "name");
    await expect(page.locator(".pk-bar__tenant")).toHaveText(name);
    await expect.poll(() => ems(page, "main h1")).toBeCloseTo(1, 1);
    await expect(page.locator(".pk-bar__logo")).toHaveCount(0);
  });
}

test("a hostile logo is drawn without its script or handlers, and asks for nothing", async ({ page }) => {
  const problems = await watch(page);
  await open(page, "hostile");
  const logo = page.locator("header.pk-bar").getByRole("img", { name: "Hostile" });
  await expect(logo).toBeVisible();
  await logo.locator("rect").click();
  expect(await logo.evaluate((el) => el.innerHTML)).not.toMatch(/script|on\w+=|style=/);
  expect(await page.evaluate(() => "__owned" in window)).toBe(false);
  expect(problems).toEqual([]);
});

test("a page's own dark surface takes the logo for a dark bar, or the name", async ({ page }) => {
  await open(page, "acme");
  await expect(page.locator("header.pk-bar").getByRole("img", { name: "Acme" })).toBeVisible();
  const tone = (on: boolean) =>
    page.evaluate((dark) => {
      const root = document.documentElement;
      if (dark) root.style.setProperty("--pk-tone-bg", "rgb(3, 8, 14)");
      else root.style.removeProperty("--pk-tone-bg");
      root.toggleAttribute("data-pk-tone", dark);
      if (dark) root.setAttribute("data-pk-tone", "dark");
    }, on);
  await tone(true);
  // Acme has no logo for a dark bar: the light one is never shown there.
  await expect(page.locator(".pk-bar__logo")).toHaveCount(0);
  await expect(page.locator(".pk-bar__tenant")).toHaveText("Acme");
  await tone(false);
  await expect(page.locator(".pk-bar__logo")).toHaveCount(1);
});

test("the opt-in compositions keep their task and reading order across contrasting brands", async ({ page }) => {
  for (const caller of ["acme", "borealis", "cinder", "spanning"] as const) {
    await open(page, caller, "compositions");
    await expect(page.locator(".pk-compose--briefing .pk-compose__lead")).toBeVisible();
    await expect(page.locator(".pk-compose--task .pk-compose__queue")).toBeVisible();
    await expect(page.locator(".pk-compose--task .pk-compose__work")).toBeVisible();
    await expect(page.locator(".pk-compose--task .pk-compose__context")).toBeVisible();
    const source = page.getByRole("button", { name: "View source note" });
    await source.click();
    await expect(page.getByRole("dialog", { name: "Source note" })).toContainText("East field");
    await page.keyboard.press("Escape");
    await expect(source).toBeFocused();
    const review = page.getByRole("button", { name: "Review the next draft" });
    await review.focus();
    await review.click();
    await expect(page.getByRole("dialog", { name: "Review draft" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Review draft" })).toBeHidden();
    await expect(review).toBeFocused();
    await review.click();
    await page.getByRole("dialog", { name: "Review draft" }).getByRole("button", { name: "Mark as reviewed" }).click();
    await expect(page.locator(".demo-transition")).toContainText("is reviewed");
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`), caller).toEqual([]);
  }
});
