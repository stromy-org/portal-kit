// @vitest-environment node
/**
 * The fake gatekeeper's tenant rule, which every portal's e2e leans on: a theme and its files
 * go to their own tenant and to nobody else, whatever the request says.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DENIED, type FakeGatekeeper, startFakeGatekeeper, TEST_CALLERS, TEST_TENANTS } from "../src/testkit/index.ts";

const ORIGIN = "https://shell.example.test";
const BRAND = { display_name: "Demo Tenant", colors: { primary: "#5a2d82" }, fonts: {}, footer: "Powered by Stromy" };
const NEUTRAL = { display_name: null, colors: {}, fonts: {}, footer: "Powered by Stromy" };
const { acme, borealis } = TEST_TENANTS as Record<"acme" | "borealis", { theme: Record<string, unknown>; files: Record<string, Uint8Array> }>;

let gate: FakeGatekeeper;
beforeAll(async () => {
  gate = await startFakeGatekeeper({
    origin: ORIGIN,
    fixtures: { nav: { engagements: [] }, brand: BRAND, profiles: {}, recipes: {}, tenants: TEST_TENANTS },
    callers: TEST_CALLERS,
  });
});
afterAll(() => gate.close());

const ask = (path: string, caller?: string, headers: Record<string, string> = {}) =>
  fetch(`${gate.url}/portal/api/${path}`, {
    headers: { Authorization: `Bearer test-token${caller ? `.${caller}` : ""}`, Origin: ORIGIN, ...headers },
  });
const brand = async (caller?: string, path = "brand", headers = {}) => (await ask(path, caller, headers)).json();

describe("a tenant's theme and files", () => {
  it("A asking for B is refused: B's fonts and logos are the one denial, the same as a file nobody has", async () => {
    const nobody = await ask(`brand/files/${"0".repeat(64)}`, "acme");
    expect([nobody.status, await nobody.text()]).toEqual([403, DENIED]);
    for (const sha of Object.keys(borealis.files)) {
      const answer = await ask(`brand/files/${sha}`, "acme");
      expect([answer.status, await answer.text()], sha).toEqual([403, DENIED]);
      // The same file does exist, for its own tenant: the refusal is about who asks.
      expect((await ask(`brand/files/${sha}`, "borealis")).status).toBe(200);
    }
  });

  it("no parameter, header or path gets A anything but A's theme", async () => {
    for (const path of ["brand?tenant=borealis", "brand?client=borealis&caller=borealis"]) {
      expect((await brand("acme", path)).theme).toEqual(acme.theme);
    }
    for (const name of ["X-Tenant", "X-Forwarded-User", "X-Caller"]) {
      expect((await brand("acme", "brand", { [name]: "borealis" })).theme).toEqual(acme.theme);
    }
    for (const path of ["brand/borealis", "brand/files/borealis", "borealis/brand", `brand/borealis/files/${Object.keys(borealis.files)[0]}`]) {
      expect((await ask(path, "acme")).status, path).toBe(403);
    }
  });

  it("tenant A gets A's theme and every file it names, byte for byte", async () => {
    expect(await brand("acme")).toEqual({ ...NEUTRAL, theme: acme.theme });
    for (const [sha, bytes] of Object.entries(acme.files)) {
      const answer = await ask(`brand/files/${sha}`, "acme");
      expect(answer.headers.get("content-type")).toBe("application/octet-stream");
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(new Uint8Array(await answer.arrayBuffer())).toEqual(bytes);
    }
  });

  it("a spanning caller and a tenant with no theme get the neutral answer, and no file", async () => {
    for (const caller of ["spanning", "plain"]) {
      expect(await brand(caller), caller).toEqual(NEUTRAL);
      for (const sha of [...Object.keys(acme.files), ...Object.keys(borealis.files)]) {
        expect((await ask(`brand/files/${sha}`, caller)).status, caller).toBe(403);
      }
    }
  });

  it("two tenants asked in turn each get their own answer", async () => {
    for (const _ of [1, 2]) {
      expect((await brand("acme")).theme.display_name).toBe("Acme");
      expect((await brand("borealis")).theme.display_name).toBe("Borealis");
    }
  });

  it("a caller nobody declared holds no token, and without callers the brand is as before", async () => {
    expect((await ask("brand", "stranger")).status).toBe(403);
    expect(await brand()).toEqual(BRAND);
    expect((await ask(`brand/files/${Object.keys(acme.files)[0]}`)).status).toBe(403);
  });

  it("the plain token signs in as a named caller, for an e2e build with one token", async () => {
    expect((await fetch(`${gate.url}/__caller/borealis`)).status).toBe(204);
    expect((await brand()).theme.display_name).toBe("Borealis");
    expect((await fetch(`${gate.url}/__caller/stranger`)).status).toBe(404);
    await fetch(`${gate.url}/__caller/`);
    expect(await brand()).toEqual(BRAND);
  });
});
