/**
 * The shared app bar and sign-in card (ORG-PLAN-823): landmarks, the current link, the
 * phone menu, in-app navigation and the reader's Sign out are the same in every portal.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountSwitch, AppBar, type BarLink, SignInCard } from "../src/index.ts";

afterEach(cleanup);

const views = (onSelect = vi.fn()): BarLink[] => [
  { key: "overview", label: "Overview", href: "/app/e/p/overview", current: true, onSelect: () => onSelect("overview") },
  { key: "briefs", label: "Briefs", href: "/app/e/p/briefs", onSelect: () => onSelect("briefs") },
];

describe("AppBar", () => {
  const full = () =>
    render(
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

  it("is the page's banner landmark", () => {
    full();
    expect(screen.getByRole("banner")).toBeTruthy();
  });

  it("names its navigation landmarks by the views and switch labels", () => {
    const { container } = full();
    expect(container.querySelector("nav.pk-bar__views")!.getAttribute("aria-label")).toBe("Views");
    expect(container.querySelector("nav.pk-bar__switch")!.getAttribute("aria-label")).toBe("Engagement");
    expect(container.querySelectorAll("nav.pk-bar__switch a")).toHaveLength(2);
  });

  it("marks the current view and the current switch item with aria-current", () => {
    const { container } = full();
    expect(container.querySelector('nav.pk-bar__views [aria-current="page"]')!.textContent).toBe("Overview");
    expect(container.querySelector('nav.pk-bar__switch [aria-current="page"]')!.textContent).toBe("Engagement 1");
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(3); // tabs, phone menu, switch
  });

  it("the phone menu's summary names the current view", () => {
    const { container } = render(<AppBar title="Intelligence" views={{ label: "Views", items: views() }} />);
    expect(container.querySelector("details.pk-bar__menu > summary")!.textContent).toBe("Views: Overview");
  });

  it("one click on a menu link closes the menu, calls onSelect and cancels the default navigation", () => {
    const chosen = vi.fn();
    const { container } = render(<AppBar title="Intelligence" views={{ label: "Views", items: views(chosen) }} />);
    const menu = container.querySelector<HTMLDetailsElement>("details.pk-bar__menu")!;
    menu.open = true;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    menu.querySelector<HTMLAnchorElement>('a[href="/app/e/p/briefs"]')!.dispatchEvent(event);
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

  it("names the signed-in account and offers Switch account when the shell passes them", () => {
    const swap = vi.fn();
    const { container } = render(
      <AppBar title="Reports" user={{ who: "Test reader", account: "reader@example.test", onSignOut: () => {}, onSwitchAccount: swap }} />,
    );
    const who = container.querySelector(".pk-who")!;
    expect(who.getAttribute("title")).toBe("reader@example.test");
    expect(who.textContent).toBe("Signed in as Test reader (reader@example.test)");
    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    expect(swap).toHaveBeenCalledOnce();
  });

  it("negative control: without onSwitchAccount the bar has Sign out only", () => {
    const { container } = render(<AppBar title="Reports" user={{ who: "Test reader", onSignOut: () => {} }} />);
    expect(screen.queryByRole("button", { name: "Switch account" })).toBeNull();
    expect(container.querySelector(".pk-who")!.hasAttribute("title")).toBe(false);
    expect(container.querySelectorAll(".pk-bar__user button")).toHaveLength(1);
  });

  it("negative control: no reader, no Sign out; one switch item, no switch", () => {
    const { container } = render(
      <AppBar title="Reports" switcher={{ label: "Reports", items: [{ key: "a", label: "A", href: "/a", current: true }] }} />,
    );
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(container.querySelector("nav.pk-bar__switch")).toBeNull();
    expect(container.querySelector("details.pk-bar__menu")).toBeNull();
  });

  it("titleAs h1 makes the title the page heading; the default is no heading", () => {
    render(<AppBar title="Arctische Storm" titleAs="h1" />);
    expect(screen.getByRole("heading", { level: 1, name: "Arctische Storm" })).toBeTruthy();
    cleanup();
    render(<AppBar title="Intelligence" />);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("align picks the width class, content by default", () => {
    expect(render(<AppBar title="A" align="full" />).container.querySelector("header")!.className).toBe("pk-bar pk-bar--full");
    cleanup();
    expect(render(<AppBar title="B" />).container.querySelector("header")!.className).toBe("pk-bar pk-bar--content");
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

describe("AccountSwitch", () => {
  it("names the signed-in account and its button opens the account picker", () => {
    const swap = vi.fn();
    render(<AccountSwitch account="reader@example.test" onSwitch={swap} />);
    expect(screen.getByText("reader@example.test")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use another account" }));
    expect(swap).toHaveBeenCalledOnce();
  });
});
