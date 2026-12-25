/**
 * The gatekeeper client: one place that turns HTTP into the shell's error taxonomy.
 *
 * - The token comes from `getToken` on every call and is never stored here, put in a
 *   URL or logged.
 * - Only GETs exist, so only GETs are retried: on a cold start (503, 429, network,
 *   timeout) with exponential backoff and jitter, honouring Retry-After, within a
 *   total budget. A denial or an invalid request is never retried.
 * - A 401 asks the auth layer for a fresh token once; a second 401 is `auth`.
 * - A cold service (nothing answered yet, or nothing for longer than the host's idle
 *   cooldown) is woken, not failed: its timeouts, network errors and 5xx are retried with
 *   the long timeout inside a wake budget (90 s by default), and the client reports
 *   `waking` so the shell can say so. Only past that budget does the call fail.
 * - `within(signal)` scopes a client to one page: every call it starts ends when the page
 *   does, so a page left early frees the service for the next one.
 * - A page has at most `recipeConcurrency` (2) recipe calls at the service; the rest wait
 *   unsent, so the 15 s timeout measures the service, not this page's own queue.
 */

import {
  type Brand,
  type Nav,
  type Profile,
  type RecipeResult,
  ContractError,
  parseBrand,
  parseNav,
  parseProfile,
  parseRecipe,
} from "../contract/index.ts";

export type FailureKind =
  | "denied" // 403 (and 404): never says whether the thing exists
  | "unavailable" // 503 after retries: no published release, or the service is waking
  | "invalid" // 400: the shell asked for something the gatekeeper does not serve
  | "auth" // 401 twice: the session must sign in again
  | "network"
  | "timeout"
  | "contract"; // the response did not match the contract

export class GatekeeperError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly status?: number,
  ) {
    super(`gatekeeper ${kind}${status ? ` (${status})` : ""}`);
    this.name = "GatekeeperError";
  }
}

/**
 * Whether the service is known to answer. `idle`: nothing asked yet, or a cold call was
 * left before it answered. `waking`: a call is riding out a cold start (until `deadline`,
 * epoch ms). `awake`: the service answered. `asleep`: the wake budget ran out unanswered.
 */
export type WakeState =
  | { k: "idle" }
  | { k: "waking"; since: number; deadline: number }
  | { k: "awake" }
  | { k: "asleep" };

/**
 * The default wake budget. Measured 2026-11-29 on a scaled-to-zero reader: a cold CORS
 * preflight took 25.9 s end to end and the first answer after it about 3.4 s more, so a
 * cold first call sits right at one 30 s attempt. 90 s is three full long attempts: it
 * covers twice the measured cold path (and a slower image pull) while a reader still sees
 * a message that says what is happening.
 */
export const WAKE_BUDGET_MS = 90_000;

export interface ClientOptions {
  /** The gatekeeper origin, e.g. https://intel.example.com (no trailing slash). */
  baseUrl: string;
  /** Returns a current access token; `fresh` asks for one past the cache. */
  getToken: (fresh?: boolean) => Promise<string>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  timeoutMs?: number;
  /** The first call after load may meet a cold start: give it longer. */
  firstTimeoutMs?: number;
  retries?: number;
  retryBudgetMs?: number;
  /** How long a cold service is given to answer, across every retry (default 90 s). */
  wakeBudgetMs?: number;
  /** After this long without an answer the service may have scaled to zero again (default 20 min). */
  coldAfterMs?: number;
  /** A cold call still unanswered after this long reports `waking` (default 3 s). */
  wakeNoticeMs?: number;
  /**
   * How many recipe calls one page (or the root client) has at the service at once
   * (default 2). The rest wait their turn unsent, so their timeout starts only when they
   * are sent, and a page left early drops them without asking.
   */
  recipeConcurrency?: number;
  now?: () => number;
}

/**
 * At most `limit` holders at once; the rest wait in order. A finished holder hands its
 * slot straight to the next waiter, so a newcomer can never jump the line, and a waiter
 * whose signal aborts leaves the line without ever holding a slot.
 */
class Admission {
  private active = 0;
  private readonly line: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  enter(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(abortError(signal));
    if (this.active < this.limit) {
      this.active++;
      return Promise.resolve(this.release());
    }
    return new Promise((resolve, reject) => {
      const leave = () => {
        const at = this.line.indexOf(turn);
        if (at >= 0) this.line.splice(at, 1);
        reject(abortError(signal!));
      };
      const turn = () => {
        signal?.removeEventListener("abort", leave);
        resolve(this.release());
      };
      this.line.push(turn);
      signal?.addEventListener("abort", leave, { once: true });
    });
  }

  private release(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.line.shift();
      if (next) next();
      else this.active--;
    };
  }
}

interface Shared {
  wake: WakeState;
  lastAnswer?: number;
  /** Cold calls in flight. */
  cold: number;
  listeners: Set<(state: WakeState) => void>;
}

/** An AbortSignal that aborts when any of the given ones does. */
function anySignal(signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const live = signals.filter((s): s is AbortSignal => Boolean(s));
  if (live.length <= 1) return live[0];
  const controller = new AbortController();
  for (const s of live) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The page was left", "AbortError");
}

const RETRYABLE = new Set([429, 502, 503, 504]);
/** Statuses a gateway gives for a replica that is not up yet: not the service answering. */
const GATEWAY = new Set([502, 504]);
const SHA256 = /^[0-9a-f]{64}$/;
/** The largest font or logo file the client takes. */
export const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

export function segment(value: string): string {
  if (!SEGMENT.test(value)) throw new GatekeeperError("invalid");
  return encodeURIComponent(value);
}

export class GatekeeperClient {
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  /** Shared by every scoped view of this client (`within`, `root`). */
  private readonly shared: Shared;
  /** The page this view of the client belongs to; none on the root. */
  private scope?: AbortSignal;
  private origin?: GatekeeperClient;
  /** This page's recipe slots; each `within` view gets its own. */
  private admission: Admission;

  constructor(private readonly options: ClientOptions) {
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.shared = { wake: { k: "idle" }, cold: 0, listeners: new Set() };
    this.admission = this.newAdmission();
  }

  private newAdmission(): Admission {
    return new Admission(Math.max(1, this.options.recipeConcurrency ?? 2));
  }

  /**
   * This client bound to one page: every call it starts also ends when `signal` aborts
   * (the page was left), with the AbortError, never a GatekeeperError. Wake state, tokens
   * and options are shared with the client it came from. Caches that outlive a page use
   * `root` instead.
   */
  within(signal: AbortSignal): GatekeeperClient {
    const scoped = Object.create(this) as GatekeeperClient;
    scoped.scope = anySignal([this.scope, signal]);
    scoped.origin = this.root;
    scoped.admission = this.newAdmission();
    return scoped;
  }

  /** The unscoped client this one was scoped from (itself when it is not scoped). Stable. */
  get root(): GatekeeperClient {
    return this.origin ?? this;
  }

  /** Where the service stands now. */
  get wake(): WakeState {
    return this.shared.wake;
  }

  /** Calls `listener` on every wake change; returns the unsubscribe. */
  onWake(listener: (state: WakeState) => void): () => void {
    this.shared.listeners.add(listener);
    return () => this.shared.listeners.delete(listener);
  }

  private setWake(state: WakeState): void {
    // One waking spell is reported once, with the first call's deadline.
    if (this.shared.wake.k === state.k) return;
    this.shared.wake = state;
    for (const listener of this.shared.listeners) listener(state);
  }

  private isCold(): boolean {
    const last = this.shared.lastAnswer;
    return last === undefined || this.now() - last > (this.options.coldAfterMs ?? 20 * 60_000);
  }

  nav(signal?: AbortSignal): Promise<Nav> {
    return this.get("/portal/api/nav", {}, signal).then(parseNav);
  }

  brand(signal?: AbortSignal): Promise<Brand> {
    return this.get("/portal/api/brand", {}, signal).then(parseBrand);
  }

  /**
   * The bytes of one font or logo file the caller's own theme names, by content hash. The
   * gatekeeper answers only for the caller's tenant; any other hash is `denied`. The bytes
   * are not trusted here: `loadTheme` checks them against the hash before any use.
   */
  async asset(handle: { sha256: string }, signal?: AbortSignal): Promise<ArrayBuffer> {
    if (!SHA256.test(handle.sha256)) throw new GatekeeperError("invalid");
    return this.get(`/portal/api/brand/files/${handle.sha256}`, {}, signal, async (response) => {
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_ASSET_BYTES) throw new Error("asset size");
      return bytes;
    }) as Promise<ArrayBuffer>;
  }

  async profile(engagement: string, period: string, signal?: AbortSignal): Promise<Profile> {
    const path = `/portal/api/e/${segment(engagement)}/${segment(period)}/profile`;
    return this.get(path, {}, signal).then(parseProfile);
  }

  async recipe(
    engagement: string,
    period: string,
    key: string,
    params: Record<string, string | number | undefined> = {},
    signal?: AbortSignal,
  ): Promise<RecipeResult> {
    const path = `/portal/api/e/${segment(engagement)}/${segment(period)}/${segment(key)}`;
    // Admitted before it is sent: a waiting call holds no request and runs no timer.
    const leave = await this.admission.enter(anySignal([this.scope, signal]));
    try {
      return parseRecipe(await this.get(path, params, signal), key);
    } finally {
      leave();
    }
  }

  private async get(
    path: string,
    params: Record<string, string | number | undefined>,
    callSignal?: AbortSignal,
    read: (response: Response) => Promise<unknown> = (response) => response.json(),
  ): Promise<unknown> {
    const url = new URL(path, this.options.baseUrl);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const signal = anySignal([this.scope, callSignal]);
    if (signal?.aborted) throw abortError(signal);
    const cold = this.isCold();
    const started = this.now();
    // Waking: a cold call rides out timeouts, network errors and gateway 502/504 until the
    // wake deadline. Once the service itself answers (any other status, its typed 503
    // "unavailable" included) the warm rules apply: a few retries inside the retry budget.
    let waking = cold;
    const deadline = started + (this.options.wakeBudgetMs ?? WAKE_BUDGET_MS);
    const retries = this.options.retries ?? 3;
    const budget = this.options.retryBudgetMs ?? 30_000;
    const mayRetry = (attempt: number) => (waking ? this.now() < deadline : attempt < retries && this.now() - started < budget);
    const report = () => this.setWake({ k: "waking", since: started, deadline });
    let notice: ReturnType<typeof setTimeout> | undefined;
    if (cold) {
      this.shared.cold++;
      notice = setTimeout(report, this.options.wakeNoticeMs ?? 3000);
    }
    let outcome: "answer" | "exhausted" | "left" = "left";
    try {
      let refreshed = false;
      for (let attempt = 0; ; attempt++) {
        if (signal?.aborted) throw abortError(signal);
        let response: Response;
        try {
          response = await this.once(url, refreshed, waking ? deadline - this.now() : undefined, signal);
        } catch (error) {
          if (signal?.aborted) throw error;
          const kind = error instanceof GatekeeperError ? error.kind : "network";
          if (mayRetry(attempt)) {
            if (waking) report();
            await this.sleep(this.backoff(attempt, waking));
            continue;
          }
          if (waking) outcome = "exhausted";
          throw new GatekeeperError(kind);
        }
        if (!GATEWAY.has(response.status)) {
          outcome = "answer";
          waking = false;
          this.shared.lastAnswer = this.now();
          this.setWake({ k: "awake" });
        }
        if (response.ok) {
          try {
            return await read(response);
          } catch {
            throw new GatekeeperError("contract", response.status);
          }
        }
        if (response.status === 401 && !refreshed) {
          refreshed = true;
          continue;
        }
        if (RETRYABLE.has(response.status) && mayRetry(attempt)) {
          if (waking) report();
          const wait = this.retryAfter(response) ?? this.backoff(attempt, waking);
          await this.sleep(waking ? Math.min(wait, Math.max(0, deadline - this.now())) : wait);
          continue;
        }
        if (waking) outcome = "exhausted";
        throw new GatekeeperError(this.kindOf(response.status), response.status);
      }
    } finally {
      if (cold) {
        clearTimeout(notice);
        this.shared.cold--;
        // The last cold call out says how the spell ended, unless one already answered.
        if (this.shared.cold === 0 && this.shared.wake.k !== "awake") {
          if (outcome === "exhausted") this.setWake({ k: "asleep" });
          else if (outcome === "left" && this.shared.wake.k === "waking") this.setWake({ k: "idle" });
        }
      }
    }
  }

  /** `waking` holds the time left to the wake deadline while the service is waking. */
  private async once(url: URL, fresh: boolean, waking: number | undefined, outer?: AbortSignal): Promise<Response> {
    const token = await this.options.getToken(fresh);
    // A page left while the token was fetched: its abort fired before the listener below.
    if (outer?.aborted) throw abortError(outer);
    // A waking service gets the long timeout on every attempt, never far past the wake
    // deadline (but never so short an attempt cannot finish a warm call).
    const timeout =
      waking !== undefined
        ? Math.min(this.options.firstTimeoutMs ?? 30_000, Math.max(waking, 5000))
        : (this.options.timeoutMs ?? 15_000);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    outer?.addEventListener("abort", onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    try {
      return await this.fetch(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      if (timedOut) throw new GatekeeperError("timeout");
      throw error;
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    }
  }

  private backoff(attempt: number, cold = false): number {
    // While waking, short waits: the long attempts already spend the budget.
    const base = 1000 * 2 ** (cold ? Math.min(attempt, 2) : attempt);
    return base / 2 + this.random() * (base / 2);
  }

  private retryAfter(response: Response): number | undefined {
    const value = response.headers.get("retry-after");
    if (!value) return undefined;
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 30) * 1000 : undefined;
  }

  private kindOf(status: number): FailureKind {
    if (status === 401) return "auth";
    if (status === 403 || status === 404) return "denied";
    if (status === 400) return "invalid";
    return "unavailable";
  }
}

export { ContractError };
