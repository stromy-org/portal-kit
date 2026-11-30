// ensure-playwright-browsers.sh: apt is a last resort, and a bounded one.
// Fakes node, playwright, sudo and timeout inside a scratch tree that mirrors the repo
// layout (scripts/ + node_modules/.bin), so no browser, no network and no apt is touched.
// The fake launch probe succeeds when `launch_ok` exists; the fake deps install creates it.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "..");
const SCRIPT = join(ROOT, "scripts", "ensure-playwright-browsers.sh");

function exe(path: string, body: string) {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}`);
  chmodSync(path, 0o755);
}

function tree() {
  const dir = mkdtempSync(join(tmpdir(), "epb-"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(SCRIPT, join(dir, "scripts", "ensure-playwright-browsers.sh"));
  mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
  const log = join(dir, "calls.log");
  exe(
    join(dir, "node_modules", ".bin", "playwright"),
    `echo "playwright $*" >> "${log}"\n` +
      `if [ "$1" = install-deps ] && [ "\${FAKE_DEPS_FIX:-}" = 1 ]; then touch "${dir}/launch_ok"; fi\n` +
      `if [ "$1" = install-deps ] && [ "\${FAKE_DEPS_FAIL:-}" = 1 ]; then exit 100; fi\n`,
  );
  const fake = join(dir, "fakebin");
  mkdirSync(fake);
  exe(
    join(fake, "node"),
    `if [ -e "${dir}/launch_ok" ]; then echo launched; exit 0; fi\necho "did not launch" >&2; exit 1\n`,
  );
  exe(join(fake, "sudo"), `echo "sudo $*" >> "${log}"\nif [ "$1" = -n ]; then shift; fi\nexec "$@"\n`);
  exe(join(fake, "timeout"), `echo "timeout $1" >> "${log}"\nshift\nexec "$@"\n`);
  writeFileSync(join(dir, "mirrors.txt"), "http://mirror.example.invalid/ubuntu\tpriority:1\n");
  return { dir, log, fake };
}

function run(t: ReturnType<typeof tree>, ci: boolean, env: Record<string, string> = {}, args = ["chromium"]) {
  const e: Record<string, string> = {
    PATH: `${t.fake}:${process.env.PATH}`,
    HOME: t.dir,
    APT_MIRRORS_FILE: join(t.dir, "mirrors.txt"),
    APT_CONF_DROPIN: join(t.dir, "apt-dropin.conf"),
    ...env,
  };
  if (ci) e.GITHUB_ACTIONS = "true";
  const r = spawnSync("bash", [join(t.dir, "scripts", "ensure-playwright-browsers.sh"), ...args], {
    env: e,
    encoding: "utf8",
    timeout: 60_000,
  });
  const calls = existsSync(t.log) ? readFileSync(t.log, "utf8") : "";
  return { r, calls };
}

describe("ensure-playwright-browsers.sh", () => {
  it("a working launch never touches apt", () => {
    const t = tree();
    writeFileSync(join(t.dir, "launch_ok"), "");
    const { r, calls } = run(t, true);
    expect(r.status, r.stderr).toBe(0);
    expect(calls).not.toContain("--with-deps");
    expect(calls).not.toContain("install-deps");
    expect(calls).not.toContain("sudo");
  });

  it("missing libraries: bounded install-deps, then launch", () => {
    const t = tree();
    const { r, calls } = run(t, true, { FAKE_DEPS_FIX: "1" }, ["firefox", "webkit"]);
    expect(r.status, r.stderr).toBe(0);
    expect(calls).toContain("install-deps firefox webkit");
    expect(calls).toContain("timeout 180");
    expect(calls).not.toContain("--with-deps");
    expect(readFileSync(join(t.dir, "apt-dropin.conf"), "utf8")).toContain("Acquire::Retries");
  });

  it("a failed deps install names the mirror", () => {
    const t = tree();
    const { r } = run(t, true, { FAKE_DEPS_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("mirror.example.invalid");
  });

  it("outside CI a launch failure fails without sudo", () => {
    const t = tree();
    const { r, calls } = run(t, false);
    expect(r.status).not.toBe(0);
    expect(calls).not.toContain("sudo");
  });
});

describe("ci.yml", () => {
  it("never runs `playwright install --with-deps`", () => {
    const wf = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(wf).not.toMatch(/playwright install[^\n]*--with-deps/);
    expect(wf).toContain("scripts/ensure-playwright-browsers.sh");
  });
});
