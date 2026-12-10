/**
 * The shared app bar and sign-in card (ORG-PLAN-823): landmarks, the current link, the
 * phone menu, in-app navigation and the reader's Sign out are the same in every portal.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppBar, type BarLink, SignInCard } from "../src/index.ts";

afterEach(cleanup);

const views = (onSelect = vi.fn()): BarLink[] => [
  { key: "overview", label: "Overview", href: "/app/e/p/overview", current: true, onSelect: () => onSelect("overview") },
  { key: "briefs", label: "Briefs", href: "/app/e/p/briefs", onSelect: () => onSelect("briefs") },
];

describe("AppBar", () => {
  it("is the banner, names its navigation landmarks and marks the current link", () => {
    const { container } = render(
      <AppBar
        title="Intelligence"
        views={{ label: "Views", items: views() }}
        switcher={{
          label: "Engagement",
          items: [
            { key: "a", label: "Engagement 1", href: "/app/a/p/", current: true },
            { key: "b", label: "Engagement 2", href: "/app/b/p/" },
          ],
        }}
        user={{ who: "Test reader", onSignOut: () => {} }}
      />,
    );
    expect(screen.getByRole("banner")).toBeTruthy();
    const tabs = container.querySelector("nav.pk-bar__views")!;
    expect(tabs.getAttribute("aria-label")).toBe("Views");
    expect(tabs.querySelector('[aria-current="page"]')!.textContent).toBe("Overview");
    const sw = container.querySelector("nav.pk-bar__switch")!;
    expect(sw.getAttribute("aria-label")).toBe("Engagement");
    expect(sw.querySelector('[aria-current="page"]')!.textContent).toBe("Engagement 1");
    expect(sw.querySelectorAll("a")).toHaveLength(2);
  });

  it("the phone menu names the current view and closes when a link is chosen", () => {
    const chosen = vi.fn();
    const { container } = render(<AppBar title="Intelligence" views={{ label: "Views", items: views(chosen) }} />);
    const menu = container.querySelector<HTMLDetailsElement>("details.pk-bar__menu")!;
    expect(menu.querySelector("summary")!.textContent).toBe("Views: Overview");
    menu.open = true;
    const link = menu.querySelector<HTMLAnchorElement>('a[href="/app/e/p/briefs"]')!;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(menu.open).toBe(false);
    expect(chosen).toHaveBeenCalledWith("briefs");
    expect(event.defaultPrevented).toBe(true);
  });

  it("a link without onSelect is followed as a plain link", () => {
    const { container } = render(
      <AppBar title="Reports" switcher={{ label: "Reports", items: [{ key: "a", label: "A", href: "/d/x?report=a", current: true }, { key: "b", label: "B", href: "/d/x?report=b" }] }} />,
    );
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    container.querySelector('a[href="/d/x?report=b"]')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("Sign out calls the reader's sign-out", () => {
    const out = vi.fn();
    render(<AppBar title="Reports" user={{ who: "Test reader", onSignOut: out }} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(out).toHaveBeenCalledOnce();
    expect(screen.getByText("Test reader")).toBeTruthy();
  });

  it("negative control: no reader, no Sign out; one switch item, no switch", () => {
    const { container } = render(
      <AppBar title="Reports" switcher={{ label: "Reports", items: [{ key: "a", label: "A", href: "/a", current: true }] }} />,
    );
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(container.querySelector("nav.pk-bar__switch")).toBeNull();
    expect(container.querySelector("details.pk-bar__menu")).toBeNull();
  });

  it("titleAs h1 makes the title the page heading; align picks the width class", () => {
    const { container } = render(<AppBar title="Arctische Storm" titleAs="h1" align="full" />);
    expect(screen.getByRole("heading", { level: 1, name: "Arctische Storm" })).toBeTruthy();
    expect(container.querySelector("header")!.className).toBe("pk-bar pk-bar--full");
    cleanup();
    const other = render(<AppBar title="Intelligence" />);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(other.container.querySelector("header")!.className).toBe("pk-bar pk-bar--content");
  });
});

describe("SignInCard", () => {
  it("is a labelled region with the product, the heading and the action", () => {
    render(
      <SignInCard product="Intelligence Portal" title="Sign in" lede="Use the work account you were invited with.">
        <button type="button">Sign in</button>
      </SignInCard>,
    );
    expect(screen.getByRole("region", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("Intelligence Portal")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });
});
