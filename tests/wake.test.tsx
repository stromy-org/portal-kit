/**
 * A cold service is woken, not failed (fleet Intel F126, 2026-11-29), and a page left
 * early stops asking (F110). The reader scales to zero; a cold preflight took 25.9 s and the
 * first answer about 3.4 s more, so the first calls met the 30 s cutoff, failed with status
 * 0, and the shell showed a terminal "took too long" with no retry.
 */
import { act, cleanup, render } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, it } from "vitest";

import {
  GatekeeperClient,
  GatekeeperError,
  pageKey,
  usePageClient,
  WAKE_BUDGET_MS,
  WakeNotice,
  type WakeState,
} from "../src/index.ts";

afterEach(cleanup);

type Step = "hang" | "offline" | Response;

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const BRAND = { display_name: null, colors: {}, fonts: {}, footer: "" };

/**
 * A scripted service on a fake clock. A hung attempt costs `attemptMs` of clock time when
 * the client gives up on it (the real timer is a few ms); a sleep costs its length.
 */
function service(script: Step[], options: { attemptMs?: number } = {}) {
  const clock = { t: 5_000_000 };
  const attempts: string[] = [];
  const signals: AbortSignal[] = [];
  const steps = [...script];
  const c = new GatekeeperClient({
    baseUrl: "https://gate.example.test",
    getToken: async () => "token",
    now: () => clock.t,
    sleep: async (ms) => {
      clock.t += ms;
    },
    random: () => 0.5,
    firstTimeoutMs: 15,
    timeoutMs: 15,
    wakeNoticeMs: 60_000,
    fetch: (input, init) => {
      attempts.push(new URL(String(input)).pathname);
      if (init?.signal) signals.push(init.signal);
      const step = steps.shift() ?? "hang";
      if (step === "offline") return Promise.reject(new TypeError("Failed to fetch"));
      if (step instanceof Response) return Promise.resolve(step);
      return new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () => {
          clock.t += options.attemptMs ?? 30_000;
          reject(new DOMException("aborted", "AbortError"));
        }),
      );
    },
  });
  const seen: WakeState["k"][] = [];
  c.onWake((s) => seen.push(s.k));
  return { c, clock, attempts, signals, seen };
}

describe("waking a cold service", () => {
  it("rides out a first call that times out, says it is waking, then answers", async () => {
    const { c, attempts, seen } = service(["hang", reply(200, BRAND)]);
    await expect(c.brand()).resolves.toMatchObject({ footer: "" });
    expect(attempts).toEqual(["/portal/api/brand", "/portal/api/brand"]);
    expect(seen).toEqual(["waking", "awake"]);
    expect(c.wake.k).toBe("awake");
  });

  it("retries a network failure while waking (a gateway answer without CORS headers)", async () => {
    const { c, attempts } = service(["offline", "offline", "offline", "offline", reply(200, { engagements: [] })]);
    await expect(c.nav()).resolves.toEqual({ engagements: [] });
    expect(attempts).toHaveLength(5);
  });

  it("keeps waking through a gateway 504, but takes the service's own 503 as an answer", async () => {
    const gateway = service([reply(504), reply(504), reply(504), reply(504), reply(504), reply(200, { engagements: [] })]);
    await expect(gateway.c.nav()).resolves.toEqual({ engagements: [] });
    // The reader's typed "unavailable" (no published release) is the service answering:
    // the warm rules apply (four attempts in all), never the wake budget.
    const typed = service([reply(503), reply(503), reply(503), reply(503), reply(503), reply(503)]);
    const started = typed.clock.t;
    await expect(typed.c.nav()).rejects.toMatchObject({ kind: "unavailable", status: 503 });
    expect(typed.attempts).toHaveLength(4);
    expect(typed.clock.t - started).toBeLessThan(30_000);
    expect(typed.c.wake.k).toBe("awake");
  });

  it("gives every concurrent cold call the long timeout and the wake budget", async () => {
    const { c, attempts } = service(["hang", "hang", reply(200, BRAND), reply(200, { engagements: [] })]);
    const [brand, nav] = await Promise.all([c.brand(), c.nav()]);
    expect(brand.footer).toBe("");
    expect(nav.engagements).toEqual([]);
    expect(attempts).toHaveLength(4);
  });

  it("fails only past the wake budget, and then says the service did not wake", async () => {
    const { c, clock, attempts, seen } = service([]);
    const started = clock.t;
    await expect(c.nav()).rejects.toEqual(new GatekeeperError("timeout"));
    const spent = clock.t - started;
    expect(spent).toBeGreaterThanOrEqual(WAKE_BUDGET_MS);
    expect(spent).toBeLessThan(WAKE_BUDGET_MS + 35_000);
    expect(attempts).toHaveLength(3);
    expect(seen).toEqual(["waking", "asleep"]);
  });

  it("treats a warm service by the warm rules, and a long-idle one as cold again", async () => {
    const { c, clock, attempts } = service([reply(200, { engagements: [] }), "hang", "hang", "hang", "hang"], { attemptMs: 15_000 });
    await c.nav();
    // Warm: 15 s attempts, the 30 s retry budget, so a hang fails well inside the wake budget.
    const started = clock.t;
    await expect(c.nav()).rejects.toEqual(new GatekeeperError("timeout"));
    expect(clock.t - started).toBeLessThan(WAKE_BUDGET_MS);
    expect(attempts.length).toBeLessThanOrEqual(5);
    const idle = service([reply(200, { engagements: [] }), "hang", reply(200, { engagements: [] })]);
    await idle.c.nav();
    idle.clock.t += 21 * 60_000; // past the reader's 30-minute cooldown, less margin
    await expect(idle.c.nav()).resolves.toEqual({ engagements: [] });
    expect(idle.seen).toContain("waking");
  });
});

describe("leaving a page aborts its calls", () => {
  it("aborts a scoped call with the AbortError and leaves the root client alone", async () => {
    const { c, signals, attempts } = service([reply(200, { engagements: [] })]);
    await c.nav(); // awake
    const page = new AbortController();
    const scoped = c.within(page.signal);
    expect(scoped.root).toBe(c);
    expect(scoped.within(new AbortController().signal).root).toBe(c);
    const left = scoped.recipe("eng_1", "2026-10", "sov_by_theme");
    const kept = c.nav();
    await new Promise((r) => setTimeout(r, 0)); // both at the service
    page.abort();
    await expect(left).rejects.toMatchObject({ name: "AbortError" });
    await expect(left).rejects.not.toBeInstanceOf(GatekeeperError);
    const sent = (path: string) => signals[attempts.lastIndexOf(path)];
    expect(sent("/portal/api/e/eng_1/2026-10/sov_by_theme")?.aborted).toBe(true);
    expect(sent("/portal/api/nav")?.aborted).toBe(false);
    void kept.catch(() => {});
    // Left while its token was still being fetched: the call never reaches the service.
    const early = new AbortController();
    const quick = c.within(early.signal);
    const sentBefore = attempts.length;
    const gone = quick.recipe("eng_1", "2026-10", "sov_by_theme");
    await Promise.resolve();
    early.abort();
    await expect(gone).rejects.toMatchObject({ name: "AbortError" });
    expect(attempts).toHaveLength(sentBefore);
    // A call started on a page already left never reaches the service.
    const before = signals.length;
    await expect(scoped.nav()).rejects.toMatchObject({ name: "AbortError" });
    expect(signals).toHaveLength(before);
  });

  it("aborts the previous page's in-flight calls on navigation (usePageClient)", async () => {
    const { c, signals } = service([reply(200, { engagements: [] })]);
    await c.nav();
    let go: (route: { engagement: string; period: string; view: string; params: Record<string, string> }) => void = () => {};
    function Shell() {
      const [route, setRoute] = useState({ engagement: "eng_1", period: "2026-10", view: "briefs", params: { brief: "brf_map" } as Record<string, string> });
      go = setRoute;
      const page = usePageClient(c, pageKey(route, ["brief"]));
      return <Page key={pageKey(route, ["brief"])} client={page} view={route.view} />;
    }
    function Page({ client, view }: { client: GatekeeperClient; view: string }) {
      useState(() => {
        // Fifteen panels' worth of calls, as a brief page sends.
        for (let i = 0; i < 15; i++) void client.recipe("eng_1", "2026-10", `r${i}`).catch(() => {});
      });
      return <h1>{view}</h1>;
    }
    const before = signals.length;
    render(<Shell />);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    // Two of the fifteen are at the service; the rest wait their turn unsent.
    const brief = signals.slice(before);
    expect(brief).toHaveLength(2);
    expect(brief.every((s) => !s.aborted)).toBe(true);
    // A filter on the same page is not a navigation.
    await act(async () => go({ engagement: "eng_1", period: "2026-10", view: "briefs", params: { brief: "brf_map", actor: "a1" } }));
    expect(brief.every((s) => !s.aborted)).toBe(true);
    await act(async () => go({ engagement: "eng_1", period: "2026-10", view: "overview", params: {} }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(brief.every((s) => s.aborted)).toBe(true);
    // The brief's thirteen waiting calls were never sent; the overview has its own two slots.
    const overview = signals.slice(before + 2);
    expect(overview).toHaveLength(2);
    expect(overview.every((s) => !s.aborted)).toBe(true);
  });
});

describe("WakeNotice", () => {
  it("shows the waking state while a cold first call rides out its budget, then clears", async () => {
    let answer: (r: Response) => void = () => {};
    const steps: Array<() => Promise<Response>> = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => new Promise<Response>((r) => (answer = r)),
    ];
    const c = new GatekeeperClient({
      baseUrl: "https://gate.example.test",
      getToken: async () => "token",
      sleep: async () => {},
      random: () => 0.5,
      fetch: () => steps.shift()!(),
    });
    const view = render(
      <>
        <header>Shell</header>
        <WakeNotice client={c} />
      </>,
    );
    expect(view.container.querySelector("[data-wake]")).toBeNull();
    const brand = c.brand();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(view.getByText("Shell")).toBeTruthy();
    expect(view.container.querySelector("[data-wake=waking]")?.textContent).toMatch(/Waking the data service/);
    expect(view.container.querySelector("[data-wake]")?.getAttribute("role")).toBe("status");
    await act(async () => {
      answer(reply(200, BRAND));
      await brand;
    });
    expect(view.container.querySelector("[data-wake]")).toBeNull();
  });
});
