/** A tenant's compiled theme: what is read, what falls back alone, and what never gets drawn. */
import { createHash } from "node:crypto";

import { act, cleanup, render } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apart, AppBar, applyTheme, type Brand, contrast, darkColours, GatekeeperClient, loadTheme, mixed, parseBrand, primaryText, safeTheme, secondSeries, type Theme, type ThemeLoader, useTenantTheme } from "../src/index.ts";
import { drawSvg, logoReads, readPng, readSvg, type TenantLogo } from "../src/theme/logo.ts";

const NEUTRAL: Theme = {
  colors: { primary: "#1f3a5f", accent: "#2f7d6d", ink: "#1b1f24", surface: "#ffffff", muted: "#5c6670" },
  fonts: { font_heading: "system-ui, sans-serif", font_body: "system-ui, sans-serif" },
};
const sha = (c: string) => c.repeat(64);
/** The compiled file, whole. */
const FILE = {
  display_name: "Acme",
  colors: { primary: "#146665", accent: "#9a4a12", ink: "#16161a", surface: "#fffdf8", muted: "#5b6472" },
  fonts: {
    heading: { family: "Acme Display", fallback: "Georgia, serif", files: [{ sha256: sha("1"), format: "woff2" }, { sha256: sha("2"), format: "truetype" }] },
    body: { family: "Acme Text", fallback: "Arial, sans-serif" },
  },
  logo: { light: { sha256: sha("3"), format: "svg" } },
  radius: 0,
  accentDevice: "rule",
};
const brandOf = (theme: unknown): Brand => parseBrand({ display_name: null, colors: {}, fonts: {}, footer: "f", theme });
const themeOf = (change: object = {}) => safeTheme(brandOf({ ...FILE, ...change }), NEUTRAL);

afterEach(() => {
  cleanup();
  applyTheme(NEUTRAL);
});

describe("reading the theme file", () => {
  it("maps every field, and a radius of 0 is a value", () => {
    expect(themeOf()).toEqual({
      colors: FILE.colors,
      fonts: { font_heading: "'Acme Display', Georgia, serif", font_body: "'Acme Text', Arial, sans-serif" },
      displayName: "Acme",
      logo: FILE.logo,
      radius: 0,
      fontFiles: { heading: FILE.fonts.heading.files },
      accentDevice: "rule",
    });
  });

  it("a low-contrast token falls back alone", () => {
    const theme = themeOf({ colors: { ...FILE.colors, accent: "#f7e08a" } });
    expect(theme.colors).toEqual({ ...FILE.colors, accent: NEUTRAL.colors.accent });
  });

  it("an absent value is the kit's own: a colour, the radius, the logo, the files", () => {
    const theme = safeTheme(brandOf({ display_name: "Acme", colors: { primary: "#146665" }, fonts: { heading: { family: "X", fallback: "serif" }, body: { family: "Y", fallback: "serif" } }, accentDevice: "none" }), NEUTRAL);
    expect(theme).toEqual({
      colors: { ...NEUTRAL.colors, primary: "#146665" },
      fonts: { font_heading: "'X', serif", font_body: "'Y', serif" },
      displayName: "Acme",
      accentDevice: "none",
    });
  });

  it("each malformed field is dropped alone", () => {
    const bad = themeOf({
      display_name: "Ac\u0000me",
      colors: { ...FILE.colors, primary: "red;}body{x:1" },
      fonts: { heading: { family: "A'; } x", fallback: "serif", files: FILE.fonts.heading.files }, body: { family: "B", fallback: "serif", files: [{ sha256: "../x", format: "woff2" }, { sha256: sha("4"), format: "svg" }] } },
      logo: { light: { sha256: sha("3"), format: "html" }, dark: { sha256: sha("5"), format: "png" } },
      radius: Number.NaN,
      accentDevice: "url(x)",
    });
    expect(bad).toEqual({
      colors: { ...FILE.colors, primary: NEUTRAL.colors.primary },
      fonts: { font_heading: NEUTRAL.fonts.font_heading, font_body: "'B', serif" },
      logo: { dark: { sha256: sha("5"), format: "png" } },
    });
    expect(themeOf({ radius: 900 }).radius).toBe(32);
    expect(themeOf({ radius: -1 }).radius).toBeUndefined();
  });

  it("a brand with no theme file reads exactly as before, and a file that is no object is ignored", () => {
    const legacy = { display_name: "x", colors: { primary: "#123456" }, fonts: { font_body: "Inter, sans-serif" }, footer: "f" };
    const before = { colors: { ...NEUTRAL.colors, primary: "#123456" }, fonts: { ...NEUTRAL.fonts, font_body: "Inter, sans-serif" } };
    expect(Object.keys(safeTheme(legacy, NEUTRAL))).toEqual(["colors", "fonts"]);
    expect(safeTheme(legacy, NEUTRAL)).toEqual(before);
    expect(safeTheme(parseBrand({ ...legacy, theme: "acme" }), NEUTRAL)).toEqual(before);
  });
});

describe("applying it", () => {
  it("sets the shape on the root, and the next theme clears what it does not say", () => {
    const root = document.documentElement;
    applyTheme(themeOf({ colors: { ...FILE.colors, ink: "#f2f4f6", surface: "#10161d", primary: "#8fb8ff", accent: "#f2b84b", muted: "#a9b4c0" } }));
    expect(root.style.getPropertyValue("--pk-radius")).toBe("0px");
    expect(root.getAttribute("data-pk-accent")).toBe("rule");
    expect(root.getAttribute("data-pk-surface")).toBe("dark");
    applyTheme(NEUTRAL);
    expect(root.style.getPropertyValue("--pk-radius")).toBe("");
    expect(root.hasAttribute("data-pk-accent")).toBe(false);
    expect(root.hasAttribute("data-pk-surface")).toBe(false);
  });

  it("the bar without a tenant is the same markup as ever", () => {
    const { container } = render(<AppBar title="Demo portal" tenant={null} />);
    expect(container.innerHTML).toBe(
      '<header class="pk-bar pk-bar--content"><div class="pk-bar__inner"><div class="pk-bar__title">' +
        '<span class="pk-bar__mark" aria-hidden="true"></span><span class="pk-bar__name">Demo portal</span></div></div></header>',
    );
  });

  it("a tenant with no logo for the bar is named in text", () => {
    const { container } = render(<AppBar title="Demo portal" tenant={{ name: "Acme", logo: {} }} />);
    expect(container.querySelector(".pk-bar__tenant")!.textContent).toBe("Acme");
    expect(container.querySelector(".pk-bar__logo")).toBeNull();
  });
});

describe("words on and in a primary that only clears the 3:1 floor", () => {
  const LIGHT = { surface: "#ffffff", ink: "#16161a" };
  it.each([
    ["just over 3:1 on white", { ...LIGHT, primary: "#949494" }],
    ["a warm one", { ...LIGHT, primary: "#e8702a" }],
    ["an ink that reads on the page but not on primary", { surface: "#ffffff", ink: "#6e6e6e", primary: "#949494" }],
    ["on a dark surface", { surface: "#10161d", ink: "#eef2f6", primary: "#6b5fb0" }],
  ])("%s: 4.5:1 at rest, hovered and as a link", (_, colors) => {
    expect(contrast(colors.primary, colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.primary, colors.surface)).toBeLessThan(4.5);
    const { on, away, link } = primaryText(colors)!;
    expect(contrast(on, colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(on, mixed(colors.primary, away, 0.88))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(link, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(link, mixed(colors.ink, colors.surface, 0.03))).toBeGreaterThanOrEqual(4.5);
  });

  it("holds for every primary the floor lets through, on a light and a dark page", () => {
    const steps = [0, 51, 102, 153, 204, 255].map((v) => v.toString(16).padStart(2, "0"));
    let looked = 0;
    for (const page of [LIGHT, { surface: "#10161d", ink: "#eef2f6" }]) {
      for (const r of steps) for (const g of steps) for (const b of steps) {
        const primary = `#${r}${g}${b}`;
        const text = contrast(primary, page.surface) >= 3 ? primaryText({ ...page, primary }) : null;
        if (!text) continue;
        looked++;
        expect(contrast(text.on, primary), primary).toBeGreaterThanOrEqual(4.5);
        expect(contrast(text.on, mixed(primary, text.away, 0.88)), primary).toBeGreaterThanOrEqual(4.5);
        expect(contrast(text.link, page.surface), primary).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(looked).toBeGreaterThan(20);
  });

  it("sets nothing for a theme that already reads: the neutral one, and today's five-colour brand", () => {
    const root = document.documentElement;
    applyTheme(themeOf({ colors: { ...FILE.colors, primary: "#e8702a" } }));
    expect(root.style.getPropertyValue("--pk-on-primary")).toBe("#16161a");
    for (const theme of [NEUTRAL, { ...NEUTRAL, colors: { primary: "#5a2d82", accent: "#0b6e4f", ink: "#111111", surface: "#ffffff", muted: "#555555" } }]) {
      applyTheme(theme);
      for (const name of ["--pk-on-primary", "--pk-on-primary-away", "--pk-link"]) expect(root.style.getPropertyValue(name)).toBe("");
    }
  });
});

describe("a dark surface", () => {
  const marks = ["series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "sup", "opp", "mix"];
  it.each(["#000000", "#10161d", "#0a3a3a", "#2b2b40", "#4a3a6a", "#006b5b", "#5f5f5f", "#747474"])("%s: marks keep 3:1 and ink 4.5:1 on every tint", (surface) => {
    const ink = "#ffffff";
    const c = darkColours({ surface, ink, primary: "#f2d04b" });
    for (const name of marks) expect(contrast(c[name]!, surface), name).toBeGreaterThanOrEqual(3);
    for (const name of ["sup-tint", "opp-tint", "mix-tint", "warn-tint", "tint", "tint-strong"]) expect(contrast(ink, c[name]!), name).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.warn!, c["warn-tint"]!)).toBeGreaterThanOrEqual(4.5);
  });
  it("a light surface keeps the stylesheet's own values", () => {
    expect(darkColours(FILE.colors)).toEqual({});
    applyTheme(themeOf());
    expect(document.documentElement.style.getPropertyValue("--pk-sup")).toBe("");
  });
  it("muted that is only just readable on the surface is made readable on the canvas too", () => {
    const muted = "#767676"; // 4.54:1 on white
    applyTheme(themeOf({ colors: { surface: "#ffffff", ink: "#16161a", primary: "#146665", muted } }));
    const shown = document.documentElement.style.getPropertyValue("--pk-muted");
    expect(contrast(muted, mixed("#16161a", "#ffffff", 0.03))).toBeLessThan(4.5);
    expect(contrast(shown, mixed("#16161a", "#ffffff", 0.03))).toBeGreaterThanOrEqual(4.5);
    applyTheme(NEUTRAL);
    expect(document.documentElement.style.getPropertyValue("--pk-muted")).toBe(NEUTRAL.colors.muted);
  });
});

describe("a theme whose accent is its primary", () => {
  it.each([
    ["#ffb27a", "#1d1030", "#f6f0fa"],
    ["#c8c8c8", "#101010", "#ffffff"],
    ["#5fc0a8", "#10161d", "#eef2f6"],
    ["#c070a0", "#10161d", "#eef2f6"],
    ["#146665", "#ffffff", "#16161a"],
  ])("%s on %s: the second series is another colour, and reads", (primary, surface, ink) => {
    const second = secondSeries({ primary, accent: primary, surface, ink })!;
    expect(apart(second, primary)).toBeGreaterThanOrEqual(60);
    expect(contrast(second, surface)).toBeGreaterThanOrEqual(3);
  });
  it("a theme with two colours keeps its accent, the neutral one included", () => {
    for (const colors of [NEUTRAL.colors, FILE.colors]) expect(secondSeries(colors)).toBeUndefined();
  });
});

describe("loading its files", () => {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
  const hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const added = new Set<unknown>();
  /** A font engine that reads any bytes but the ones that say "broken". */
  class Face {
    constructor(readonly family: string, readonly data: ArrayBuffer, readonly descriptors: object) {}
    async load() {
      if (new TextDecoder().decode(this.data).startsWith("broken")) throw new Error("not a font");
      return this;
    }
  }
  beforeEach(() => {
    added.clear();
    vi.stubGlobal("FontFace", Face);
    Object.defineProperty(document, "fonts", { value: { add: (f: unknown) => added.add(f), delete: (f: unknown) => added.delete(f) }, configurable: true });
  });
  afterEach(() => {
    applyTheme(NEUTRAL);
    vi.unstubAllGlobals();
  });
  const font = (...texts: string[]) => ({ family: "Acme Display", fallback: "serif", files: texts.map((t) => ({ sha256: hash(t), format: "woff2" })) });
  const store = (...texts: string[]): ThemeLoader => {
    const held = new Map(texts.map((t) => [hash(t), t]));
    return async ({ sha256 }) => bytes(held.get(sha256)!);
  };
  const heading = () => document.documentElement.style.getPropertyValue("--pk-font-heading");

  it("registers a face from the bytes over every weight, under its own name", async () => {
    const theme = themeOf({ fonts: { heading: font("a"), body: font("b") }, logo: undefined });
    applyTheme(theme);
    expect(await loadTheme(theme, store("a", "b"))).toEqual({ name: "Acme", logo: {} });
    expect([...added].map((f) => (f as Face).descriptors)).toEqual(Array(2).fill({ weight: "1 1000", style: "normal" }));
    expect(new Set([...added].map((f) => (f as Face).family)).size).toBe(2);
    expect(heading()).toBe(`"pk-heading-${hash("a").slice(0, 12)}", 'Acme Display', serif`);
    applyTheme(NEUTRAL);
    expect(added.size).toBe(0);
  });

  it("refuses bytes that are not the file the theme names", async () => {
    const theme = themeOf({ fonts: { heading: font("a"), body: font("b") } });
    applyTheme(theme);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>';
    expect(await loadTheme(theme, async () => bytes(svg))).toEqual({ name: "Acme", logo: {} });
    expect(added.size).toBe(0);
    expect(heading()).toBe("'Acme Display', serif");
  });

  it("takes the next format when the first cannot be read, and a failed loader stops nothing", async () => {
    const theme = themeOf({ fonts: { heading: font("broken", "a"), body: font("gone") } });
    applyTheme(theme);
    await loadTheme(theme, async (h) => (h.sha256 === hash("gone") ? Promise.reject(new Error("denied")) : store("broken", "a")(h)));
    expect([...added].map((f) => (f as Face).family)).toEqual([`pk-heading-${hash("a").slice(0, 12)}`]);
  });

  it("asks once for a file two roles share", async () => {
    const theme = themeOf({ fonts: { heading: font("a"), body: font("a") }, logo: undefined });
    applyTheme(theme);
    const load = vi.fn(store("a"));
    await loadTheme(theme, load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(added.size).toBe(2);
  });

  it("a slow file of an earlier theme never lands on a later one", async () => {
    const theme = themeOf({ fonts: { heading: font("a"), body: font("b") } });
    applyTheme(theme);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const loading = loadTheme(theme, async (h) => (await held, store("a", "b")(h)));
    applyTheme(NEUTRAL);
    release();
    expect(await loading).toBeNull();
    expect(added.size).toBe(0);
    expect(heading()).toBe(NEUTRAL.fonts.font_heading);
  });
});

describe("the hook a shell calls", () => {
  it("asks once for a client, again on a new attempt, and stays neutral when the call fails", async () => {
    const brand = vi.fn(async (): Promise<Brand> => brandOf({ ...FILE, logo: undefined, fonts: undefined }));
    brand.mockRejectedValueOnce(new Error("unavailable"));
    const source = { brand, asset: async () => Promise.reject(new Error("none")) };
    const Shell = ({ attempt }: { attempt: number }) => {
      const { brand: answer, tenant } = useTenantTheme(source, NEUTRAL, attempt);
      return <p>{`${answer?.footer ?? "-"} ${tenant?.name ?? "-"}`}</p>;
    };
    const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
    const { container, rerender } = render(<Shell attempt={0} />);
    await settle();
    expect(container.textContent).toBe("- -");
    expect(document.documentElement.style.getPropertyValue("--pk-primary")).toBe(NEUTRAL.colors.primary);
    rerender(<Shell attempt={0} />);
    await settle();
    expect(brand).toHaveBeenCalledTimes(1);
    rerender(<Shell attempt={1} />);
    await vi.waitFor(() => expect(container.textContent).toBe("f Acme"));
    expect(brand).toHaveBeenCalledTimes(2);
    expect(document.documentElement.style.getPropertyValue("--pk-primary")).toBe("#146665");
  });
});

describe("asking for a file", () => {
  const client = (answer: Response) => {
    const asked: string[] = [];
    const c = new GatekeeperClient({
      baseUrl: "https://gate.example.test",
      getToken: async () => "t",
      fetch: async (url) => (asked.push(String(url)), answer),
      sleep: async () => {},
    });
    return { c, asked };
  };
  it("asks by hash alone, and refuses anything else before it is sent", async () => {
    const { c, asked } = client(new Response("bytes"));
    expect(new TextDecoder().decode(await c.asset({ sha256: sha("a") }))).toBe("bytes");
    expect(asked).toEqual([`https://gate.example.test/portal/api/brand/files/${sha("a")}`]);
    await expect(c.asset({ sha256: "../nav" })).rejects.toMatchObject({ kind: "invalid" });
    expect(asked).toHaveLength(1);
  });
  it("words a refusal and an empty file", async () => {
    await expect(client(new Response("{}", { status: 403 })).c.asset({ sha256: sha("a") })).rejects.toMatchObject({ kind: "denied" });
    await expect(client(new Response("")).c.asset({ sha256: sha("a") })).rejects.toMatchObject({ kind: "contract" });
  });
});

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const svg = (inner: string, attrs = 'viewBox="0 0 10 10"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;
const draw = (inner: string, attrs?: string) => {
  const logo = readSvg(encode(svg(inner, attrs)));
  return logo && drawSvg(logo as TenantLogo & { kind: "svg" });
};
const SHAPE = '<path d="M0 0h10v10z"/>';

describe("a logo's SVG", () => {
  it("loses scripts, handlers and editor content, and keeps the drawing", () => {
    const el = draw(
      `<script>alert(1)</script><metadata><x/></metadata><serif:view/><g onclick="alert(1)" data-x="1"><path d="M0 0h10v10z" onload="alert(1)" fill="#123456"/></g>`,
      'viewBox="0 0 10 10" onload="alert(1)" width="100" height="100"',
    )!;
    expect(el.querySelectorAll("*")).toHaveLength(2);
    const path = el.querySelector("path")!;
    expect([...path.attributes].map((a) => a.name)).toEqual(["d", "fill"]);
    expect([...el.attributes].map((a) => a.name).sort()).toEqual(["preserveAspectRatio", "viewBox"]);
    expect(el.outerHTML).not.toMatch(/on\w+=|script|alert/);
  });

  it.each([
    ["foreignObject", `${SHAPE}<foreignObject><p>x</p></foreignObject>`],
    ["an image", `${SHAPE}<image href="https://example.test/x.png"/>`],
    ["text", `${SHAPE}<text>Acme</text>`],
    ["animation", `<path d="M0 0h10v10z"><animate attributeName="href" to="x"/></path>`],
    ["an outside use", `${SHAPE}<use xlink:href="https://example.test/a.svg#b"/>`],
    ["an outside paint", '<path d="M0 0h10v10z" fill="url(https://example.test/a.svg#b)"/>'],
    ["an escaped url in a style", '<path d="M0 0h10v10z" style="fill:u\\72l(https://example.test/a)"/>'],
    ["an unknown function", '<path d="M0 0h10v10z" fill="image-set(1)"/>'],
    ["an at-rule", `<style>@import "https://example.test/a.css";</style>${SHAPE}`],
    ["a selector it cannot honour", `<style>g > path{fill:red}</style>${SHAPE}`],
    ["a use of a use", `<defs><g id="a">${SHAPE}</g><g id="b"><use href="#a"/></g></defs><use href="#b"/>`],
    ["an entity of its own", '<path d="M0 0h10v10z" fill="&evil;"/>'],
    ["an unbalanced tag", "<g>"],
    ["groups nested without end", `${"<g>".repeat(100)}${SHAPE}${"</g>".repeat(100)}`],
    ["no drawing at all", "<g/>"],
  ])("refuses the whole logo for %s", (_, inner) => {
    expect(draw(inner)).toBeUndefined();
  });

  it("needs a size, and takes it from width and height when there is no viewBox", () => {
    expect(draw(SHAPE, "")).toBeUndefined();
    expect(draw(SHAPE, 'width="40px" height="10"')!.getAttribute("viewBox")).toBe("0 0 40 10");
  });

  it("turns the logo's own CSS into attributes, in the order CSS gives", () => {
    const el = draw(
      '<style>/* x */ .a,.b{fill:#111111;font-family:X} path{fill:#222222;stroke:#333333} #c{fill:#444444}</style>' +
        '<path class="a" d="M0 0h1" fill="#999999"/><path id="c" class="a" d="M0 0h1"/><path class="b" style="fill:#555555 !important" d="M0 0h1"/><path d="M0 0h1" fill="#999999"/>',
    )!;
    expect([...el.querySelectorAll("path")].map((p) => p.getAttribute("fill"))).toEqual(["#111111", "#444444", "#555555", "#222222"]);
    expect(el.querySelector("path")!.getAttribute("stroke")).toBe("#333333");
    expect(el.outerHTML).not.toMatch(/style|class|font/);
  });

  it("gives each drawing its own ids, so two logos never share a gradient", () => {
    const inner = '<defs><linearGradient id="g"><stop offset="0" stop-color="#111111"/></linearGradient></defs><rect width="9" height="9" fill="url(\'#g\')"/>';
    const [one, two] = [draw(inner)!, draw(inner)!];
    const id = (el: Element) => el.querySelector("linearGradient")!.id;
    expect(id(one)).not.toBe(id(two));
    expect(one.querySelector("rect")!.getAttribute("fill")).toBe(`url(#${id(one)})`);
  });

  it("a PNG must be one, and no larger than a logo has reason to be", () => {
    const head = (width: number) => {
      const px = new Uint8Array(24);
      px.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      new DataView(px.buffer).setUint32(16, width);
      new DataView(px.buffer).setUint32(20, 6000);
      return px.buffer;
    };
    expect(readPng(head(4000))).toMatchObject({ kind: "png", ratio: 2 / 3 });
    expect(readPng(head(4001))).toBeUndefined();
    expect(readPng(encode("<html>not a png, long enough to look at</html>"))).toBeUndefined();
  });
});

describe("whether a logo reads on its bar", () => {
  /** A 10 by 4 picture, one colour per column (null: transparent). */
  const row = (columns: Array<[number, number, number] | null>) => {
    const px = new Uint8ClampedArray(10 * 4 * 4);
    for (let y = 0; y < 4; y++) columns.forEach((c, x) => c && px.set([...c, 255], (y * 10 + x) * 4));
    return px;
  };
  const DARK: [number, number, number] = [20, 40, 60];
  const WHITE: [number, number, number] = [255, 255, 255];
  const reads = (columns: Array<[number, number, number] | null>, bar = WHITE) => logoReads(row(columns), 10, 4, bar);

  it("dark on light and light on dark read; the same colour as the bar does not", () => {
    expect(reads(Array(10).fill(DARK))).toBe(true);
    expect(reads(Array(10).fill(WHITE), DARK)).toBe(true);
    expect(reads(Array(10).fill(WHITE))).toBe(false);
    expect(reads(Array(10).fill(null))).toBe(false);
  });
  it("a symbol that reads does not save a wordmark that does not", () => {
    expect(reads([DARK, DARK, DARK, null, ...Array(6).fill(WHITE)])).toBe(false);
  });
  it("lettering on a plate of the bar's own colour reads", () => {
    expect(reads([WHITE, DARK, WHITE, DARK, WHITE, WHITE, DARK, WHITE, DARK, WHITE])).toBe(true);
  });
});
