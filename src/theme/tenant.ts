/**
 * A tenant's files: fonts and logo, fetched after sign-in and never bundled.
 *
 * One build serves every tenant, so a build that held one tenant's files would send them to
 * all the others. The shell supplies a loader that asks its signed-in API for one handle.
 * Every file is checked against its SHA-256 before use, and any file that is missing,
 * refused, altered or unreadable falls back alone: the family's fallback for a face, the
 * tenant's name in text for a logo. No failure here can stop a page.
 *
 * None of this needs a policy directive. A face built from bytes is not a fetch, so
 * `font-src` is not asked; an SVG is built element by element; a PNG is a `data:` image,
 * which the shells' `img-src 'self' data:` already allows.
 */

import { keepFace, themeTurn } from "./faces.ts";
import type { AssetHandle, FontRole, Theme } from "./index.ts";
import { readPng, readSvg, type TenantLogo } from "./logo.ts";

/** Returns the bytes the signed-in API gives for one handle, or rejects. */
export type ThemeLoader = (handle: AssetHandle, signal?: AbortSignal) => Promise<ArrayBuffer>;

/** What the app bar shows for the tenant. */
export interface TenantBrand {
  name: string;
  /** The logos that arrived whole, by the bar they are drawn for. */
  logo: Partial<Record<"light" | "dark", TenantLogo>>;
}

export async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The bytes of a handle, or undefined when they did not arrive or are not that file. */
async function verified(load: ThemeLoader, handle: AssetHandle, signal?: AbortSignal): Promise<ArrayBuffer | undefined> {
  try {
    const bytes = await load(handle, signal);
    return (await sha256(bytes)) === handle.sha256 ? bytes : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Loads the theme's fonts and logos. Call it after `applyTheme(theme)`: the page is already
 * in the tenant's colours and fallback fonts, and each face takes over when it is ready.
 * Resolves with what the app bar needs, or null when the theme names no tenant.
 */
export async function loadTheme(
  theme: Theme,
  load: ThemeLoader,
  options: { root?: HTMLElement; signal?: AbortSignal } = {},
): Promise<TenantBrand | null> {
  const { root = document.documentElement, signal } = options;
  const turn = themeTurn();
  const stale = () => Boolean(signal?.aborted) || themeTurn() !== turn;
  // Heading and body may name the same file: one request each.
  const pending = new Map<string, Promise<ArrayBuffer | undefined>>();
  const bytesOf = (handle: AssetHandle) => {
    let bytes = pending.get(handle.sha256);
    if (!bytes) pending.set(handle.sha256, (bytes = verified(load, handle, signal)));
    return bytes;
  };

  const font = async (role: FontRole) => {
    const family = theme.fonts[`font_${role}`];
    for (const handle of theme.fontFiles?.[role] ?? []) {
      const bytes = await bytesOf(handle);
      if (stale()) return;
      if (!bytes) continue;
      // Its own name per role and file: heading and body may share a family with other files.
      const name = `pk-${role}-${handle.sha256.slice(0, 12)}`;
      try {
        // The file is one upright cut (or a variable font): registered over every weight, so
        // the browser never fakes a bold and a variable font is not stuck at its default.
        const face = await new FontFace(name, bytes, { weight: "1 1000", style: "normal" }).load();
        if (stale()) return;
        keepFace(face);
        root.style.setProperty(`--pk-font-${role}`, family ? `"${name}", ${family}` : `"${name}"`);
        return;
      } catch {
        // Not a font this browser reads: try the next format of the same cut.
      }
    }
  };

  const logo: TenantBrand["logo"] = {};
  const mark = async (bar: "light" | "dark") => {
    const handle = theme.logo?.[bar];
    const bytes = handle && (await bytesOf(handle));
    const found = bytes && (handle.format === "svg" ? readSvg(bytes) : readPng(bytes));
    if (found) logo[bar] = found;
  };

  await Promise.all([font("heading"), font("body"), mark("light"), mark("dark")]);
  return theme.displayName && !stale() ? { name: theme.displayName, logo } : null;
}
