/** @jsxImportSource preact */
/** The two pieces a shell renders with: the hook that applies the tenant's theme, and its mark. */

import { useEffect, useRef, useState } from "preact/hooks";

import type { Brand } from "../contract/index.ts";
import { applyTheme, safeTheme, type Theme } from "./index.ts";
import { drawSvg, isDark, readsOnBar, type TenantLogo } from "./logo.ts";
import { loadTheme, type TenantBrand, type ThemeLoader } from "./tenant.ts";

/** Where a shell's theme comes from: its signed-in API. `GatekeeperClient` is one. */
export interface ThemeSource {
  brand(signal?: AbortSignal): Promise<Brand>;
  asset: ThemeLoader;
}

export interface TenantTheme {
  /** The gatekeeper's brand answer (its footer line); null until it arrives, or if it fails. */
  brand: Brand | null;
  /** The tenant, for `AppBar`'s `tenant`; null for a reader with no theme of their own. */
  tenant: TenantBrand | null;
}

/**
 * Asks for the signed-in reader's theme once, applies it over `neutral`, then loads its
 * fonts and logo. Without a theme (none stored, several tenants, a failed call) the page
 * keeps the neutral look. A shell with a Try again passes a new `attempt` to ask once more.
 */
export function useTenantTheme(source: ThemeSource, neutral: Theme, attempt = 0): TenantTheme {
  const [found, setFound] = useState<TenantTheme>({ brand: null, tenant: null });
  useEffect(() => {
    const page = new AbortController();
    const { signal } = page;
    source.brand(signal).then(
      async (brand) => {
        if (signal.aborted) return;
        const theme = safeTheme(brand, neutral);
        applyTheme(theme);
        setFound({ brand, tenant: null });
        const tenant = await loadTheme(theme, (handle, s) => source.asset(handle, s), { signal });
        if (!signal.aborted && tenant) setFound({ brand, tenant });
      },
      () => {
        if (!signal.aborted) applyTheme(neutral);
      },
    );
    return () => page.abort();
  }, [source, attempt]);
  return found;
}

type Rgb = [number, number, number];

function rgb(value: string): Rgb | null {
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** The bar's colours as painted now, followed when the theme or a page's own surface changes them. */
function useBarColours(inside: { current: HTMLElement | null }): { bg: Rgb; ink: Rgb } | null {
  const [key, setKey] = useState("");
  useEffect(() => {
    const bar = inside.current?.closest(".pk-bar");
    if (!bar) return;
    const read = () => {
      const style = getComputedStyle(bar);
      setKey(`${style.backgroundColor}|${style.color}`);
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-pk-tone", "data-pk-surface"] });
    return () => watch.disconnect();
  }, []);
  const [bg, ink] = key.split("|").map(rgb);
  return bg && ink ? { bg, ink } : null;
}

/**
 * The tenant in the bar: its logo for this bar when there is one and it reads there
 * (`logoReads`), else its name in text. `data-shows` says which once that is settled.
 */
export function TenantMark({ tenant }: { tenant: TenantBrand }) {
  const box = useRef<HTMLSpanElement>(null);
  const colours = useBarColours(box);
  /** Undefined until it is known what this bar can show. */
  const [logo, setLogo] = useState<TenantLogo | null | undefined>();
  const key = colours && [...colours.bg, ...colours.ink].join();
  useEffect(() => {
    if (!colours) return;
    let live = true;
    // The variant drawn for this kind of bar, never the other one.
    const found = tenant.logo[isDark(colours.bg) ? "dark" : "light"];
    if (!found) setLogo(null);
    else void readsOnBar(found, colours.bg, colours.ink).then((ok) => live && setLogo(ok ? found : null));
    return () => {
      live = false;
    };
  }, [tenant, key]);
  return (
    <span class="pk-bar__tenant" ref={box} data-shows={logo === undefined ? undefined : logo ? "logo" : "name"}>
      {logo?.kind === "png" && <img class="pk-bar__logo" src={logo.src} alt={tenant.name} />}
      {logo?.kind === "svg" && <InlineLogo logo={logo} name={tenant.name} />}
      {!logo && (
        <>
          <span class="pk-bar__mark" aria-hidden="true" />
          <span class="pk-bar__tenant-name">{tenant.name}</span>
        </>
      )}
    </span>
  );
}

function InlineLogo({ logo, name }: { logo: TenantLogo & { kind: "svg" }; name: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => host.current?.replaceChildren(drawSvg(logo)), [logo]);
  return <span class="pk-bar__logo" role="img" aria-label={name} ref={host} />;
}
