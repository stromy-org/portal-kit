/**
 * Runtime tenant theme (portal-shell.md decision 10).
 *
 * The gatekeeper sends a token map; the shell validates every value again, guards
 * contrast, and applies tokens with `style.setProperty` on the root element. That is
 * a CSSOM write, which a strict style-src does not block; `setAttribute('style')`
 * and `cssText` go through the attribute path and would be blocked, so they are never
 * used. A failed or missing brand leaves the neutral tokens in place.
 *
 * A tenant with a compiled theme file (`Brand.theme`) also brings a corner radius, an accent
 * device, font files and a logo. Files are named by content hash and never bundled: one
 * build serves every tenant. `loadTheme` (tenant.ts) fetches them through a loader the shell
 * supplies, after `applyTheme` has set everything that needs no file.
 */

import type { Brand } from "../contract/index.ts";
import { dropFaces } from "./faces.ts";

export const COLOR_TOKENS = ["primary", "accent", "ink", "surface", "muted"] as const;
export const FONT_TOKENS = ["font_heading", "font_body"] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT = /^[A-Za-z0-9 ,'-]{1,80}$/;

export interface Theme {
  colors: Partial<Record<(typeof COLOR_TOKENS)[number], string>>;
  fonts: Partial<Record<(typeof FONT_TOKENS)[number], string>>;
  /** The tenant's name, shown in the bar when it has no logo that reads there. */
  displayName?: string;
  /** The logo for a light and for a dark bar. */
  logo?: Partial<Record<"light" | "dark", AssetHandle>>;
  /** Corner radius of a card, in px. 0 is a value: square corners. */
  radius?: number;
  /** One upright cut per role, the same cut once per format, best first. */
  fontFiles?: Partial<Record<FontRole, AssetHandle[]>>;
  accentDevice?: AccentDevice;
}

/** A file named by the SHA-256 of its bytes. */
export interface AssetHandle {
  sha256: string;
  format: string;
}

export type FontRole = "heading" | "body";
export const ACCENT_DEVICES = ["none", "rule", "bar", "motif"] as const;
export type AccentDevice = (typeof ACCENT_DEVICES)[number];

const FONT_FORMATS = ["woff2", "woff", "truetype", "opentype"];
const LOGO_FORMATS = ["svg", "png"];
const SHA256 = /^[0-9a-f]{64}$/;
/** A card's corner never rounds more than this, whatever the file says. */
export const MAX_RADIUS = 32;

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function handle(v: unknown, formats: string[]): AssetHandle | undefined {
  const { sha256, format } = record(v);
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) return undefined;
  if (typeof format !== "string" || !formats.includes(format)) return undefined;
  return { sha256, format };
}

/** The theme file's fields in the kit's own names, each shape-checked; a bad one is left out. */
function readThemeFile(file: Record<string, unknown>): { colors: Record<string, unknown>; fonts: Record<string, unknown>; rest: Omit<Theme, "colors" | "fonts"> } {
  const rest: Omit<Theme, "colors" | "fonts"> = {};
  const name = file.display_name;
  if (typeof name === "string" && name.trim() && name.length <= 80 && !/\p{C}/u.test(name)) rest.displayName = name.trim();

  const fonts: Record<string, string> = {};
  const fontFiles: Theme["fontFiles"] = {};
  for (const role of ["heading", "body"] as const) {
    const { family, fallback, files } = record(record(file.fonts)[role]);
    if (typeof family !== "string" || typeof fallback !== "string" || /[',]/.test(family)) continue;
    const value = `'${family}', ${fallback}`;
    if (!FONT.test(value)) continue;
    fonts[`font_${role}`] = value;
    const usable = (Array.isArray(files) ? files : []).slice(0, 4).flatMap((f) => handle(f, FONT_FORMATS) ?? []);
    if (usable.length) fontFiles[role] = usable;
  }
  if (Object.keys(fontFiles).length) rest.fontFiles = fontFiles;

  const logo: Theme["logo"] = {};
  for (const bar of ["light", "dark"] as const) {
    const found = handle(record(file.logo)[bar], LOGO_FORMATS);
    if (found) logo[bar] = found;
  }
  if (Object.keys(logo).length) rest.logo = logo;

  const { radius } = file;
  if (typeof radius === "number" && Number.isFinite(radius) && radius >= 0) rest.radius = Math.min(radius, MAX_RADIUS);
  const device = ACCENT_DEVICES.find((d) => d === file.accentDevice);
  if (device) rest.accentDevice = device;
  return { colors: record(file.colors), fonts, rest };
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Keeps only well-formed tokens, then drops any colour that would fail contrast
 * against the surface it sits on: text (ink, muted) needs 4.5:1, UI colours 3:1.
 * A brand that carries a compiled theme file is read from that file alone.
 */
export function safeTheme(brand: Brand | null, neutral: Theme): Theme {
  const colors: Theme["colors"] = { ...neutral.colors };
  const fonts: Theme["fonts"] = { ...neutral.fonts };
  const file = brand?.theme ? readThemeFile(brand.theme) : undefined;
  const source: { colors: Record<string, unknown>; fonts: Record<string, unknown> } | null = file ?? brand;
  if (source) {
    for (const key of COLOR_TOKENS) {
      const value = source.colors[key];
      if (typeof value === "string" && HEX.test(value)) colors[key] = value;
    }
    for (const key of FONT_TOKENS) {
      const value = source.fonts[key];
      if (typeof value === "string" && FONT.test(value)) fonts[key] = value;
    }
  }
  const surface = colors.surface ?? "#ffffff";
  const floor: Record<string, number> = { ink: 4.5, muted: 4.5, primary: 3, accent: 3 };
  for (const [key, min] of Object.entries(floor)) {
    const k = key as (typeof COLOR_TOKENS)[number];
    const value = colors[k];
    if (value !== undefined && contrast(value, surface) < min) colors[k] = neutral.colors[k];
  }
  if (colors.surface !== neutral.colors.surface && colors.ink && contrast(colors.ink, surface) < 4.5) {
    colors.surface = neutral.colors.surface;
  }
  return { colors, fonts, ...file?.rest };
}

/**
 * Sets everything a theme says that needs no file: colours, font families, the radius, the
 * accent device, and whether the surface is dark (kit.css re-derives its fixed tints there).
 * What a theme does not say is cleared, so a tenant's shape never outlives its theme.
 */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  dropFaces();
  for (const key of COLOR_TOKENS) {
    const value = theme.colors[key];
    if (value !== undefined) root.style.setProperty(`--pk-${key}`, value);
  }
  for (const key of FONT_TOKENS) {
    const value = theme.fonts[key];
    if (value !== undefined) root.style.setProperty(`--pk-${key.replace("_", "-")}`, value);
  }
  if (theme.radius === undefined) root.style.removeProperty("--pk-radius");
  else root.style.setProperty("--pk-radius", `${theme.radius}px`);
  mark(root, "data-pk-accent", theme.accentDevice === "none" ? undefined : theme.accentDevice);
  const { surface } = theme.colors;
  mark(root, "data-pk-surface", surface && luminance(surface) < DARK_BELOW ? "dark" : undefined);
}

/** A surface below this WCAG relative luminance is dark (the app bar's tone uses the same line). */
export const DARK_BELOW = 0.18;

function mark(root: HTMLElement, name: string, value: string | undefined): void {
  if (value === undefined) root.removeAttribute(name);
  else root.setAttribute(name, value);
}
