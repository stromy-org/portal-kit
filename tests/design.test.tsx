/**
 * The dashboard design primitives (fleet Intel T84): headline figures, a panel's question
 * as its subtitle, a chart that draws at its figure's width, and a one-value chart drawn
 * as a stat when the consumer asks for it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { render } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BarChart, Kpi, KpiGrid, LineChart, PanelFrame, type PanelState } from "../src/index.ts";

describe("headline figures", () => {
  it("is one description list: each tile a label, the figure and its sublabel", () => {
    const { container } = render(
      <KpiGrid label="This period at a glance" class="ip-kpis">
        <Kpi label="Documents read" value="1,204" sub="in 2026-10" />
        <Kpi label="Briefs" value="3" />
      </KpiGrid>,
    );
    const dl = container.querySelector("dl.pk-kpis.ip-kpis")!;
    expect(dl.getAttribute("aria-label")).toBe("This period at a glance");
    const tiles = dl.querySelectorAll(".pk-kpi");
    expect(tiles).toHaveLength(2);
    expect(tiles[0]!.querySelector("dt")!.textContent).toBe("Documents read");
    expect(tiles[0]!.querySelector("dd.pk-kpi__value")!.textContent).toBe("1,204");
    expect(tiles[0]!.querySelector("dd.pk-kpi__sub")!.textContent).toBe("in 2026-10");
    expect(tiles[1]!.querySelector("dd.pk-kpi__sub")).toBeNull();
  });
});

describe("a panel's question", () => {
  const states: Array<PanelState<number>> = [{ k: "loading" }, { k: "ready", data: 1, caveats: [] }, { k: "unavailable" }];
  it("sits under the title as a subtitle, in every state, and is not a heading", () => {
    for (const state of states) {
      const { container, unmount } = render(
        <PanelFrame title="Top issues" lede="Which issues carry most statements?" state={state}>
          {() => <p>body</p>}
        </PanelFrame>,
      );
      const head = container.querySelector(".pk-panel__head")!;
      expect(head.querySelector("h2")!.textContent).toBe("Top issues");
      expect(head.querySelector("p.pk-panel__lede")!.textContent).toBe("Which issues carry most statements?");
      unmount();
    }
  });
  it("leaves a panel without one as it was: the title alone", () => {
    const { container } = render(
      <PanelFrame title="Top issues" state={{ k: "loading" }}>
        {() => null}
      </PanelFrame>,
    );
    expect(container.querySelector(".pk-panel__lede")).toBeNull();
    expect(container.querySelector("h2.pk-panel__title")!.textContent).toBe("Top issues");
  });
});

describe("a chart draws at its figure's width", () => {
  afterEach(() => vi.unstubAllGlobals());
  const measured = (width: number) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    return vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  };

  it("maps one viewBox unit to one pixel of a wide figure, so text keeps its size", () => {
    const spy = measured(980);
    const { container } = render(<BarChart caption="Shares" data={[{ label: "A", value: 3 }, { label: "B", value: 1 }]} />);
    expect(container.querySelector("svg[role=img]")!.getAttribute("viewBox")).toMatch(/^0 0 980 /);
    const line = render(<LineChart caption="Trend" series={[{ name: "A", points: [{ at: "2026-10-01", value: 1 }, { at: "2026-10-08", value: 2 }] }]} />);
    expect(line.container.querySelector("svg[role=img]")!.getAttribute("viewBox")).toMatch(/^0 0 980 /);
    spy.mockRestore();
  });

  it("never draws narrower than the floor, and a given width wins", () => {
    const spy = measured(120);
    const { container } = render(<BarChart caption="Shares" data={[{ label: "A", value: 3 }]} />);
    expect(container.querySelector("svg[role=img]")!.getAttribute("viewBox")).toMatch(/^0 0 280 /);
    const fixed = render(<BarChart caption="Shares" width={500} data={[{ label: "A", value: 3 }]} />);
    expect(fixed.container.querySelector("svg[role=img]")!.getAttribute("viewBox")).toMatch(/^0 0 500 /);
    spy.mockRestore();
  });
});

describe("one value", () => {
  const one = [{ label: "Network tariffs", value: 8, n: 8 }];
  it("draws as a stat when asked: the figure, its name and its unit in words, with the table", () => {
    const { container } = render(<BarChart caption="Statements naming each issue" data={one} unit="statements naming the issue" denominator="63 statements the brief kept" oneValue="stat" />);
    const figure = container.querySelector("figure.pk-chart.pk-chart--single")!;
    expect(figure.querySelector(".pk-single__value")!.textContent).toBe("8");
    expect(figure.querySelector(".pk-single__label")!.textContent).toBe("Network tariffs");
    expect(figure.querySelector(".pk-single__unit")!.textContent).toContain("out of 63 statements the brief kept");
    expect(figure.querySelector("[role=img]")!.getAttribute("aria-label")).toContain("highest is Network tariffs at 8");
    expect(figure.querySelector("details.pk-chart__data table")).not.toBeNull();
    expect(figure.querySelector("svg rect")).toBeNull();
  });
  it("keeps its bar by default, and a withheld value or two values never become a stat", () => {
    expect(render(<BarChart caption="c" data={one} />).container.querySelector(".pk-single")).toBeNull();
    expect(render(<BarChart caption="c" data={[{ label: "A", value: 1, suppressed: true }]} oneValue="stat" />).container.querySelector(".pk-single")).toBeNull();
    expect(render(<BarChart caption="c" data={[...one, { label: "B", value: 2 }]} oneValue="stat" />).container.querySelector(".pk-single")).toBeNull();
  });
});

describe("the stylesheet", () => {
  const css = readFileSync(join(__dirname, "../src/styles/kit.css"), "utf8");
  it("drops the focus box only on elements the keyboard cannot reach, never on a control", () => {
    const rule = /:where\(([^)]*)\)\[tabindex="-1"\]:focus-visible\s*\{\s*outline: none;/.exec(css);
    expect(rule).not.toBeNull();
    const tags = rule![1]!.split(",").map((t) => t.trim());
    for (const control of ["a", "button", "input", "select", "textarea", "summary"]) expect(tags).not.toContain(control);
    expect(css).toMatch(/:focus-visible \{\s*outline: 3px solid var\(--pk-accent\);/);
  });
  it("writes no brand colour into the derived surfaces: each mixes the theme's tokens", () => {
    for (const token of ["--pk-canvas", "--pk-rule-soft", "--pk-tint", "--pk-tint-strong"]) {
      const decl = new RegExp(`${token}: ([^;]+);`).exec(css)?.[1] ?? "";
      expect(decl, token).toMatch(/^color-mix\(in srgb, var\(--pk-(ink|primary)\)/);
    }
  });

  it("ships opt-in compositions without changing the default layout", () => {
    expect(css).toMatch(/\.pk-compose--briefing\s*\{/);
    expect(css).toMatch(/\.pk-compose--task\s*\{/);
    expect(css).toMatch(/\.pk-compose--briefing \.pk-compose__index/);
    expect(css).toMatch(/\.pk-compose--task \.pk-compose__queue/);
    expect(css).toMatch(/@media \(max-width: 42rem\)/);
    for (const raw of css.matchAll(/\.pk-compose[^{}]*\{([^}]*)\}/g)) {
      expect(raw[1]).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });
});
