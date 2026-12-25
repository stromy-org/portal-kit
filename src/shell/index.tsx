/** @jsxImportSource preact */
/**
 * The frame every portal shares (ORG-PLAN-823): the app bar, the sign-in card and the
 * surface tone. A shell passes its title, links, switch, tools and reader; the markup,
 * roles and phone layout are the same in every portal. Colours come only from --pk-*
 * tokens (the tenant theme), or from a page's own surface when it opts in through
 * applySurfaceTone. Nothing writes an inline style: the shell CSP forbids it.
 */
import type { ComponentChildren } from "preact";

import type { TenantBrand } from "../theme/tenant.ts";
import { TenantMark } from "../theme/view.tsx";

/** One link in the bar: a view, an engagement, a report. */
export interface BarLink {
  /** Stable key for the list. */
  key: string;
  label: string;
  /** The real address, so a new tab, a bookmark and a reader without script all work. */
  href: string;
  current?: boolean;
  /** In-app navigation: called instead of following the link (default prevented). */
  onSelect?: () => void;
}

export interface BarLinks {
  /** The landmark's name ("Views", "Engagement", "Reports"). */
  label: string;
  items: BarLink[];
}

export interface AppBarProps {
  /** The product or brand name beside the mark. */
  title: ComponentChildren;
  /**
   * The signed-in reader's tenant (`useTenantTheme`): its logo, or its name in text, takes
   * the place of the mark. Without one the bar is the product's own.
   */
  tenant?: TenantBrand | null;
  /** "h1" when the bar names the page (a reader with no heading of its own). Default "span". */
  titleAs?: "h1" | "span";
  /** "content" lines the bar up with the page column; "full" spans the window. Default "content". */
  align?: "content" | "full";
  /** The views: tabs on a desktop, a menu naming the current one on a phone. */
  views?: BarLinks;
  /** An exclusive switch (engagements, campaigns). Shown only with two or more items. */
  switcher?: BarLinks & { showLabel?: boolean };
  /** Page tools beside the reader: status lines, downloads. */
  tools?: ComponentChildren;
  /**
   * The signed-in reader. Without it the bar shows no Sign out. `account` is the address
   * the reader signed in with: two accounts of one person share a name, so the bar names
   * it. `onSwitchAccount` adds Switch account (desktop widths), which opens the sign-in
   * account picker; a phone's refused reader gets the same action from `AccountSwitch`.
   */
  user?: { who: string; account?: string; onSignOut: () => void; onSwitchAccount?: () => void };
}

function follow(link: BarLink, close?: (e: MouseEvent) => void) {
  return (e: MouseEvent) => {
    close?.(e);
    if (!link.onSelect) return;
    e.preventDefault();
    link.onSelect();
  };
}

function closeMenu(e: MouseEvent) {
  const menu = (e.currentTarget as HTMLElement | null)?.closest("details");
  if (menu) menu.open = false;
}

function links(items: BarLink[], close?: (e: MouseEvent) => void) {
  return items.map((link) => (
    <a key={link.key} href={link.href} aria-current={link.current ? "page" : undefined} onClick={follow(link, close)}>
      {link.label}
    </a>
  ));
}

/** The app bar. One row on a desktop; on a phone, the title row then one row of navigation. */
export function AppBar(props: AppBarProps) {
  const { title, tenant, titleAs = "span", align = "content", views, switcher, tools, user } = props;
  const Name = titleAs;
  const showViews = Boolean(views && views.items.length);
  const current = views?.items.find((v) => v.current);
  return (
    <header class={`pk-bar pk-bar--${align}`}>
      <div class="pk-bar__inner">
        <div class="pk-bar__title">
          {tenant ? <TenantMark tenant={tenant} /> : <span class="pk-bar__mark" aria-hidden="true" />}
          <Name class="pk-bar__name">{title}</Name>
        </div>
        {showViews && (
          <nav class="pk-bar__views" aria-label={views!.label}>
            {links(views!.items)}
          </nav>
        )}
        {showViews && (
          <details class="pk-bar__menu">
            <summary>
              <span class="pk-visually-hidden">{views!.label}: </span>
              {current?.label ?? views!.label}
            </summary>
            <nav aria-label={views!.label}>{links(views!.items, closeMenu)}</nav>
          </details>
        )}
        {switcher && switcher.items.length > 1 && (
          <nav class="pk-bar__switch" aria-label={switcher.label}>
            {switcher.showLabel && (
              <span class="pk-bar__label" aria-hidden="true">
                {switcher.label}
              </span>
            )}
            <span class="pk-segmented">{links(switcher.items)}</span>
          </nav>
        )}
        {tools && <div class="pk-bar__tools">{tools}</div>}
        {user && (
          <div class="pk-bar__user">
            <span class="pk-who" title={user.account}>
              <span class="pk-visually-hidden">Signed in as </span>
              {user.who}
              {user.account && user.account !== user.who && <span class="pk-visually-hidden"> ({user.account})</span>}
            </span>
            {user.onSwitchAccount && (
              <button type="button" class="pk-bar__switch-account" onClick={() => user.onSwitchAccount!()}>
                Switch account
              </button>
            )}
            <button type="button" onClick={() => user.onSignOut()}>
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

export interface SignInCardProps {
  /** The product name above the heading, beside the mark. */
  product?: ComponentChildren;
  title: ComponentChildren;
  lede?: ComponentChildren;
  /** The action: a sign-in button or link. */
  children?: ComponentChildren;
}

/** The card a signed-out reader sees. Static pages use the same classes (see kit.css). */
export function SignInCard({ product, title, lede, children }: SignInCardProps) {
  return (
    <section class="pk-signin" aria-labelledby="pk-signin-title">
      {product ? (
        <p class="pk-signin__product">
          <span class="pk-bar__mark" aria-hidden="true" />
          {product}
        </p>
      ) : null}
      <h1 id="pk-signin-title">{title}</h1>
      {lede ? <p class="pk-signin__lede">{lede}</p> : null}
      {children}
    </section>
  );
}

export interface AccountSwitchProps {
  /** The address this tab is signed in with. */
  account: string;
  /** Opens the sign-in account picker (`Session.switchAccount`). */
  onSwitch: () => void;
}

/**
 * What a refused reader needs beside the refusal: which account this tab is signed in
 * with, and the way to another one. A browser signs in with the Microsoft account it
 * already holds, which is not always the invited one.
 */
export function AccountSwitch({ account, onSwitch }: AccountSwitchProps) {
  return (
    <div class="pk-account">
      <p>
        You are signed in as <strong>{account}</strong>.
      </p>
      <button type="button" class="pk-button pk-button--primary" onClick={() => onSwitch()}>
        Use another account
      </button>
    </div>
  );
}

export interface SurfaceTone {
  /** The colour, rebuilt from its three channels. */
  color: string;
  tone: "dark" | "light";
}

const RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(1|0?\.\d+|0)\s*)?\)$/;

/**
 * A page's own background as the bar's surface: only an opaque rgb()/rgba(…, 1) with
 * channels up to 255 is kept, and the colour is rebuilt from the three numbers, so no
 * other text ever reaches a style. Dark below WCAG relative luminance 0.18.
 */
export function surfaceTone(background: unknown): SurfaceTone | null {
  if (typeof background !== "string") return null;
  const m = RGB.exec(background.trim());
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number) as [number, number, number];
  if ([r, g, b].some((v) => v > 255) || (m[4] !== undefined && Number(m[4]) < 1)) return null;
  const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return { color: `rgb(${r}, ${g}, ${b})`, tone: luminance < 0.18 ? "dark" : "light" };
}

/**
 * The page and the bar take this surface (`data-pk-tone` and `--pk-tone-bg` on the root,
 * through CSSOM). A value surfaceTone refuses clears any tone, back to the tenant theme.
 */
export function applySurfaceTone(background: unknown, root: HTMLElement = document.documentElement): SurfaceTone | null {
  const found = surfaceTone(background);
  if (!found) {
    clearSurfaceTone(root);
    return null;
  }
  root.style.setProperty("--pk-tone-bg", found.color);
  root.setAttribute("data-pk-tone", found.tone);
  return found;
}

/** Back to the tenant theme. */
export function clearSurfaceTone(root: HTMLElement = document.documentElement): void {
  root.removeAttribute("data-pk-tone");
  root.style.removeProperty("--pk-tone-bg");
}
