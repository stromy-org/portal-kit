/**
 * A page has at most two recipe calls at the service (ORG-PLAN-605 design.md, "Request and
 * render bounds"). Before this, a brief page sent all fifteen at once: the reader runs two
 * at a time, so the rest spent their 15 s client timeout waiting in its queue, and a
 * slow page timed out panels that the service never started (fleet Intel F110).
 */
import { describe, expect, it } from "vitest";

import { GatekeeperClient } from "../src/index.ts";

const RECIPE = { key: "r", release_id: "rel_1", columns: [], rows: [], caveats: [], params: {} };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** A service that holds every request until the test answers it. */
function held(extra: Partial<ConstructorParameters<typeof GatekeeperClient>[0]> = {}) {
  const open: Array<{ path: string; answer: () => void; signal?: AbortSignal | null }> = [];
  let peak = 0;
  const sent: string[] = [];
  const c = new GatekeeperClient({
    baseUrl: "https://gate.example.test",
    getToken: async () => "token",
    sleep: async () => {},
    random: () => 0.5,
    wakeNoticeMs: 60_000,
    fetch: (input, init) => {
      const path = new URL(String(input)).pathname;
      sent.push(path);
      return new Promise<Response>((resolve, reject) => {
        const entry = {
          path,
          signal: init?.signal,
          answer: () => {
            open.splice(open.indexOf(entry), 1);
            resolve(ok(path.endsWith("/nav") ? { engagements: [] } : { ...RECIPE, key: path.split("/").at(-1) }));
          },
        };
        open.push(entry);
        peak = Math.max(peak, open.filter((o) => o.path.includes("/e/")).length);
        init?.signal?.addEventListener("abort", () => {
          const at = open.indexOf(entry);
          if (at >= 0) open.splice(at, 1);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    },
    ...extra,
  });
  return { c, open, sent, peak: () => peak };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function awake(made: ReturnType<typeof held>) {
  const nav = made.c.nav();
  await settle();
  made.open[0]!.answer();
  await nav;
  made.sent.length = 0;
}

describe("recipe admission", () => {
  it("sends at most two of a page's fifteen calls at once, and every call answers", async () => {
    const made = held();
    await awake(made);
    const page = made.c.within(new AbortController().signal);
    const calls = Array.from({ length: 15 }, (_, i) => page.recipe("eng_1", "2026-10", `r${i}`));
    await settle();
    expect(made.sent).toHaveLength(2);
    while (made.open.length) {
      made.open[0]!.answer();
      await settle();
      expect(made.open.length).toBeLessThanOrEqual(2);
    }
    const results = await Promise.all(calls);
    expect(results.map((r) => r.key)).toEqual(Array.from({ length: 15 }, (_, i) => `r${i}`));
    expect(made.peak()).toBe(2);
    // Sent in the order asked.
    expect(made.sent.map((p) => p.split("/").at(-1))).toEqual(results.map((r) => r.key));
  });

  it("negative control: without the bound all fifteen go out together", async () => {
    const made = held({ recipeConcurrency: Number.POSITIVE_INFINITY });
    await awake(made);
    const page = made.c.within(new AbortController().signal);
    const calls = Array.from({ length: 15 }, (_, i) => page.recipe("eng_1", "2026-10", `r${i}`));
    await settle();
    expect(made.peak()).toBe(15);
    while (made.open.length) made.open[0]!.answer();
    await Promise.all(calls);
  });

  it("a page left early never sends its waiting calls, and every call ends with the AbortError", async () => {
    const made = held();
    await awake(made);
    const left = new AbortController();
    const page = made.c.within(left.signal);
    const calls = Array.from({ length: 15 }, (_, i) => page.recipe("eng_1", "2026-10", `r${i}`));
    await settle();
    left.abort();
    const outcomes = await Promise.allSettled(calls);
    expect(outcomes.every((o) => o.status === "rejected" && (o.reason as Error).name === "AbortError")).toBe(true);
    expect(made.sent).toHaveLength(2);
    expect(made.open).toHaveLength(0);
    // The next page starts with its own two slots, not behind the last one.
    const next = made.c.within(new AbortController().signal);
    const a = next.recipe("eng_1", "2026-10", "a");
    const b = next.recipe("eng_1", "2026-10", "b");
    await settle();
    expect(made.sent.slice(2)).toHaveLength(2);
    made.open.slice().forEach((o) => o.answer());
    await Promise.all([a, b]);
  });

  it("a waiting call cancelled on its own leaves the line and frees nothing it never held", async () => {
    const made = held();
    await awake(made);
    const page = made.c.within(new AbortController().signal);
    const first = [page.recipe("eng_1", "2026-10", "a"), page.recipe("eng_1", "2026-10", "b")];
    const mine = new AbortController();
    const dropped = page.recipe("eng_1", "2026-10", "dropped", {}, mine.signal);
    const later = page.recipe("eng_1", "2026-10", "c");
    await settle();
    mine.abort();
    await expect(dropped).rejects.toMatchObject({ name: "AbortError" });
    made.open[0]!.answer();
    await settle();
    // The freed slot went to the next waiter, and the bound still holds.
    expect(made.sent.map((p) => p.split("/").at(-1))).toEqual(["a", "b", "c"]);
    expect(made.open).toHaveLength(2);
    made.open.slice().forEach((o) => o.answer());
    await Promise.all([...first, later]);
    expect(made.peak()).toBe(2);
  });

  it("does not hold back the shell's own calls or another page", async () => {
    const made = held();
    await awake(made);
    const page = made.c.within(new AbortController().signal);
    const busy = [page.recipe("eng_1", "2026-10", "a"), page.recipe("eng_1", "2026-10", "b")];
    const other = made.c.within(new AbortController().signal);
    const shell = [made.c.nav(), page.profile("eng_1", "2026-10"), other.recipe("eng_1", "2026-10", "x")];
    await settle();
    expect(made.sent).toHaveLength(5);
    made.open.slice().forEach((o) => o.answer());
    await Promise.allSettled([...busy, ...shell]);
  });

  /**
   * Real timers, and a service that runs two calls at a time as the reader does: each takes
   * 30 ms, the client's timeout is 100 ms. Sent all at once, the last of ten calls wait
   * 120 ms in the service's queue and time out; admitted two at a time, every call answers
   * with 70 ms to spare.
   */
  function twoSlotService(extra: Partial<ConstructorParameters<typeof GatekeeperClient>[0]>) {
    let running = 0;
    const queue: Array<() => void> = [];
    const free = () => {
      running--;
      queue.shift()?.();
    };
    return new GatekeeperClient({
      baseUrl: "https://gate.example.test",
      getToken: async () => "token",
      random: () => 0.5,
      retries: 0,
      timeoutMs: 100,
      ...extra,
      fetch: (input, init) =>
        new Promise((resolve, reject) => {
          const path = new URL(String(input)).pathname;
          let t: ReturnType<typeof setTimeout> | undefined;
          const run = () => {
            running++;
            t = setTimeout(() => {
              free();
              resolve(ok(path.endsWith("/nav") ? { engagements: [] } : { ...RECIPE, key: path.split("/").at(-1) }));
            }, 30);
          };
          if (running < 2) run();
          else queue.push(run);
          init?.signal?.addEventListener("abort", () => {
            const at = queue.indexOf(run);
            if (at >= 0) queue.splice(at, 1);
            else if (t !== undefined) {
              clearTimeout(t);
              free();
            }
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    });
  }

  async function tenCalls(c: GatekeeperClient) {
    await c.nav(); // awake: warm calls get the 100 ms timeout
    const page = c.within(new AbortController().signal);
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => page.recipe("eng_1", "2026-10", `r${i}`)));
    return results.map((r) => (r.status === "fulfilled" ? "ok" : (r.reason as { kind?: string }).kind));
  }

  it("starts a call's timeout when it is sent, not when it was asked", async () => {
    expect(await tenCalls(twoSlotService({}))).toEqual(Array(10).fill("ok"));
  });

  it("negative control: sent all at once, the service's queue spends the later calls' timeout", async () => {
    expect(await tenCalls(twoSlotService({ recipeConcurrency: Number.POSITIVE_INFINITY }))).toContain("timeout");
  });
});
