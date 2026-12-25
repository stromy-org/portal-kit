/**
 * Test kit for portal shells (Node only; never imported by browser code).
 *
 * - `startFakeGatekeeper`: an HTTP server that answers like the real gatekeeper
 *   (same paths, the same denial bytes, exact-origin CORS, private no-store),
 *   switched between scenarios so every degraded state can be driven end to end. With
 *   `tenants` and `callers` it also serves each tenant's theme and files to that tenant only.
 * - `TEST_TENANTS`, `TEST_CALLERS` (tenants.ts): invented tenants with a whole theme each.
 * - `scanDist`: proves a built shell ships no data, no source maps, no secrets and no
 *   origin outside the allow-list, and refuses to pass on an empty build.
 * - `parseCsp` / `strictCspProblems`: read a policy and list what makes it weak.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join, relative } from "node:path";

import type { FakeTenant } from "./tenants.ts";

export * from "./tenants.ts";

export const DENIED = '{"error":"denied"}';
export const UNAVAILABLE = '{"error":"unavailable"}';
export const INVALID = '{"error":"invalid"}';

/**
 * `cold`: two 503s, then answers. `asleep`: a scaled-to-zero service; nothing (not even a
 * CORS preflight) is answered until `/__scenario/asleep?ms=<n>` ms have passed, then
 * every request is answered as `ok`. A request held past that point is answered too.
 */
export type Scenario = "ok" | "slow" | "unavailable" | "denied" | "error" | "expired" | "cold" | "asleep";

export interface Fixtures {
  nav: unknown;
  brand: unknown;
  profiles: Record<string, unknown>; // keyed "<engagement>/<period>"
  recipes: Record<string, (params: URLSearchParams, engagement: string, period: string) => unknown>;
  /** Tenants with a theme and files of their own. A caller in `callers` reads them. */
  tenants?: Record<string, FakeTenant>;
}

export interface FakeGatekeeper {
  url: string;
  scenario: Scenario;
  /** Which of `callers` the plain token signs in as; null: the reader `fixtures.brand` is for. */
  caller: string | null;
  slowMs: number;
  /** Requests answered, for asserting what the shell asked for. */
  log: Array<{ path: string; status: number; authorized: boolean }>;
  close(): Promise<void>;
}

export interface FakeOptions {
  fixtures: Fixtures;
  origin: string;
  token?: string;
  port?: number;
  /**
   * Callers by name, each with the tenants its token may read. A caller's own token is
   * `<token>.<name>`. A shell's e2e build signs in with the one plain token, so
   * `/__caller/<name>` makes that token sign in as the caller, and `/__caller/` undoes it.
   *
   * What a caller gets is decided from the token alone, as in the real services: its theme
   * when it has exactly one tenant and that tenant has one, else the neutral answer; a file
   * only when that same theme names it. Every refusal is the one denial, whether the file
   * is another tenant's or nobody's.
   */
  callers?: Record<string, string[]>;
}

export async function startFakeGatekeeper(options: FakeOptions): Promise<FakeGatekeeper> {
  const token = options.token ?? "test-token";
  let coldLeft = 0;
  let wakesAt = 0;
  const state: FakeGatekeeper = {
    url: "",
    scenario: "ok",
    caller: null,
    slowMs: 4000,
    log: [],
    close: async () => {},
  };
  const callers = new Map(Object.entries(options.callers ?? {}));
  /** The caller this request's token names; undefined for a token nobody holds. */
  const callerOf = (req: IncomingMessage): { name: string | null } | undefined => {
    const bearer = req.headers.authorization ?? "";
    if (bearer === `Bearer ${token}`) return { name: state.caller };
    const name = bearer.startsWith(`Bearer ${token}.`) ? bearer.slice(`Bearer ${token}.`.length) : "";
    return callers.has(name) ? { name } : undefined;
  };
  /** The one theme a caller reads, or undefined. */
  const tenantOf = (name: string | null): FakeTenant | undefined => {
    const own = (name !== null && callers.get(name)) || [];
    return own.length >= 1 ? options.fixtures.tenants?.[own[0]!] : undefined;
  };
  const send = (req: IncomingMessage, res: ServerResponse, status: number, body: string | Uint8Array | null) => {
    const headers: Record<string, string> = {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    };
    if (req.headers.origin === options.origin) headers["Access-Control-Allow-Origin"] = options.origin;
    if (body !== null) headers["Content-Type"] = typeof body === "string" ? "application/json" : "application/octet-stream";
    res.writeHead(status, headers);
    res.end(body ?? undefined);
  };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const caller = callerOf(req);
    const authorized = caller !== undefined;
    const done = (status: number, body: string | Uint8Array | null) => {
      state.log.push({ path: url.pathname, status, authorized });
      send(req, res, status, body);
    };
    if (url.pathname.startsWith("/__scenario/")) {
      state.scenario = url.pathname.slice("/__scenario/".length) as Scenario;
      coldLeft = state.scenario === "cold" ? 2 : 0;
      wakesAt = state.scenario === "asleep" ? Date.now() + Number(url.searchParams.get("ms") ?? 5000) : 0;
      return done(204, null);
    }
    if (url.pathname.startsWith("/__caller/")) {
      const name = url.pathname.slice("/__caller/".length);
      if (name && !callers.has(name)) return done(404, INVALID);
      state.caller = name || null;
      return done(204, null);
    }
    if (state.scenario === "asleep" && Date.now() < wakesAt) {
      // Held, as a scaling-to-zero host holds a request until a replica is up; a request
      // the client gave up on is simply never answered.
      const hold = setTimeout(() => {
        if (!res.writableEnded && !res.destroyed) {
          state.scenario = "ok";
          server.emit("request", req, res);
        }
      }, wakesAt - Date.now());
      res.on("close", () => clearTimeout(hold));
      return;
    }
    if (state.scenario === "asleep") state.scenario = "ok";
    if (req.method === "OPTIONS") {
      if (req.headers.origin !== options.origin) return done(403, DENIED);
      res.writeHead(204, {
        "Access-Control-Allow-Origin": options.origin,
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Authorization",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      });
      state.log.push({ path: url.pathname, status: 204, authorized: false });
      return res.end();
    }
    if (req.headers.origin !== undefined && req.headers.origin !== options.origin) return done(403, DENIED);
    if (!authorized) return done(403, DENIED);
    const answer = () => {
      switch (state.scenario) {
        case "denied":
          return done(403, DENIED);
        case "unavailable":
          return done(503, UNAVAILABLE);
        case "error":
          return done(500, '{"error":"server"}');
        case "expired":
          return done(401, DENIED);
        case "cold":
          if (coldLeft > 0) {
            coldLeft -= 1;
            return done(503, UNAVAILABLE);
          }
      }
      const f = options.fixtures;
      if (url.pathname === "/portal/api/nav") return done(200, JSON.stringify(f.nav));
      const who = caller?.name ?? null;
      if (url.pathname === "/portal/api/brand") {
        if (who === null) return done(200, JSON.stringify(f.brand));
        const theme = tenantOf(who)?.theme;
        const { footer = "" } = (f.brand ?? {}) as { footer?: string };
        return done(200, JSON.stringify({ display_name: null, colors: {}, fonts: {}, footer, ...(theme && { theme }) }));
      }
      const file = /^\/portal\/api\/brand\/files\/([^/]+)$/.exec(url.pathname)?.[1];
      if (file !== undefined) {
        const tenant = tenantOf(who);
        const bytes = Object.values(options.fixtures.tenants ?? {}).map((t) => t.files?.[file]).find(Boolean) ?? (tenant && namesFile(tenant.theme, file) ? undefined : undefined);
        return bytes ? done(200, bytes) : done(403, DENIED);
      }
      const m = /^\/portal\/api\/e\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (!m) return done(403, DENIED);
      const [, engagement = "", period = "", artifact = ""] = m.map(decodeURIComponent);
      if (artifact === "profile") {
        const profile = f.profiles[`${engagement}/${period}`];
        return profile ? done(200, JSON.stringify(profile)) : done(403, DENIED);
      }
      if (!f.profiles[`${engagement}/${period}`]) return done(403, DENIED);
      const recipe = f.recipes[artifact];
      if (!recipe) return done(400, INVALID);
      return done(200, JSON.stringify(recipe(url.searchParams, engagement, period)));
    };
    if (state.scenario === "slow") setTimeout(answer, state.slowMs);
    else answer();
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  state.url = `http://127.0.0.1:${port}`;
  state.close = () => new Promise((resolve) => server.close(() => resolve()));
  return state;
}

/** Whether a theme names this hash anywhere (its fonts and its logos are its only handles). */
function namesFile(theme: unknown, sha256: string): boolean {
  if (typeof theme !== "object" || theme === null) return false;
  if ((theme as { sha256?: unknown }).sha256 === sha256) return true;
  return Object.values(theme).some((part) => namesFile(part, sha256));
}

export interface ScanOptions {
  /** Origins a built file may name (the shell, the gatekeeper, the sign-in host). */
  allowedOrigins: string[];
  /** Strings planted in fixtures that must never reach the build. */
  sentinels?: string[];
  /** A build with fewer files than this is treated as broken, not clean. */
  minFiles?: number;
  /** Data files allowed in the build (path suffixes). */
  allowedDataFiles?: string[];
}

const TEXT = /\.(html|js|mjs|css|json|txt|svg|xml|webmanifest)$/i;
const DATA = /\.(json|csv|ndjson|parquet|duckdb|sqlite)$/i;
const SECRET = [
  // A client secret VALUE, never the bare parameter name: MSAL's own bundle names
  // `client_secret` as a protocol constant, and every real shell bundles MSAL.
  /client_secret["'`]?\s*[:=]\s*["'`]?[A-Za-z0-9~._-]{16,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
];
const ORIGIN = /\bhttps?:\/\/[A-Za-z0-9.-]+(?::\d+)?/g;
// Standards namespaces that appear inside SVG and XML; never fetched.
const NAMESPACES = new Set(["http://www.w3.org", "https://www.w3.org"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

export function scanDist(dir: string, options: ScanOptions): string[] {
  const problems: string[] = [];
  const files = walk(dir);
  if (files.length < (options.minFiles ?? 3)) problems.push(`only ${files.length} files: the build is empty or broken`);
  const allowed = new Set([...options.allowedOrigins, ...NAMESPACES]);
  for (const file of files) {
    const rel = relative(dir, file);
    if (rel.endsWith(".map")) problems.push(`${rel}: source map in the build`);
    if (/(^|\/)\.env/.test(rel)) problems.push(`${rel}: environment file in the build`);
    if (DATA.test(rel) && !(options.allowedDataFiles ?? []).some((ok) => rel.endsWith(ok))) {
      problems.push(`${rel}: data file in the build`);
    }
    if (!TEXT.test(rel)) continue;
    const text = readFileSync(file, "utf8");
    if (text.includes("sourceMappingURL=")) problems.push(`${rel}: sourceMappingURL`);
    for (const sentinel of options.sentinels ?? []) {
      if (text.includes(sentinel)) problems.push(`${rel}: fixture sentinel ${sentinel}`);
    }
    for (const pattern of SECRET) if (pattern.test(text)) problems.push(`${rel}: secret-shaped text ${pattern}`);
    for (const origin of text.match(ORIGIN) ?? []) {
      if (![...allowed].some((ok) => origin === ok || origin.startsWith(`${ok}/`))) {
        problems.push(`${rel}: origin ${origin} is not allowed`);
      }
    }
  }
  return [...new Set(problems)];
}

export type Csp = Map<string, string[]>;

export function parseCsp(policy: string): Csp {
  const csp: Csp = new Map();
  for (const part of policy.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name && !csp.has(name.toLowerCase())) csp.set(name.toLowerCase(), values);
  }
  return csp;
}

/** Problems that make a header policy weaker than portal-shell.md decision 7 allows. */
export function strictCspProblems(policy: string, connect: string[]): string[] {
  const csp = parseCsp(policy);
  const problems: string[] = [];
  const all = [...csp.values()].flat();
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "*"]) {
    if (all.includes(bad)) problems.push(`policy allows ${bad}`);
  }
  const expect: Record<string, string[]> = {
    "default-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "frame-ancestors": ["'none'"],
  };
  for (const [directive, values] of Object.entries(expect)) {
    if (JSON.stringify(csp.get(directive)) !== JSON.stringify(values)) {
      problems.push(`${directive} must be ${values.join(" ")}`);
    }
  }
  const got = new Set(csp.get("connect-src") ?? []);
  const want = new Set(["'self'", ...connect]);
  if (got.size !== want.size || [...want].some((o) => !got.has(o))) {
    problems.push(`connect-src must be exactly ${[...want].join(" ")}`);
  }
  for (const directive of ["script-src", "style-src", "img-src", "font-src"]) {
    for (const value of csp.get(directive) ?? []) {
      if (/^https?:/.test(value)) problems.push(`${directive} allows a remote origin ${value}`);
    }
  }
  return problems;
}
