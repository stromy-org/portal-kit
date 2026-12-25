/** Fictional fixtures for the kit's own browser tests. The sentinel must never reach a build. */

import { type FakeTenant, type Fixtures, filesOf, handleFor, TEST_CALLERS, TEST_TENANTS, WIDE_WOFF2 } from "../src/testkit/index.ts";

export const SENTINEL = "FIXTURE-SENTINEL-7f3a";

const documents = Array.from({ length: 12 }, (_, i) => ({
  record_id: `doc_${String(i + 1).padStart(2, "0")}`,
  title: `${SENTINEL} sample document ${i + 1}`,
  outlet: i % 2 ? "Example Daily" : "Sample Weekly",
}));

const svg = (inner: string) => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 20">${inner}</svg>`);
/** The light tenant with another logo: what the bar does with a file it cannot use. */
function withLogo(name: string, logo: Uint8Array, held = logo): FakeTenant {
  const { theme } = TEST_TENANTS.acme!;
  const light = handleFor(logo, "svg");
  return { theme: { ...theme, display_name: name, logo: { light } }, files: { ...filesOf(WIDE_WOFF2), [light.sha256]: held } };
}
const TENANTS: Record<string, FakeTenant> = {
  ...TEST_TENANTS,
  // The store gives other bytes than the ones the theme names.
  altered: withLogo("Altered", svg('<rect width="60" height="20" fill="#146665"/>'), svg('<rect width="60" height="20" fill="#000000"/>')),
  // A white logo named for a light bar.
  pale: withLogo("Pale", svg('<rect width="60" height="20" fill="#ffffff"/>')),
  // A primary that only just clears the kit's 3:1 floor on white.
  faint: { theme: { ...TEST_TENANTS.acme!.theme, colors: { primary: "#e8702a", ink: "#16161a" }, logo: undefined } },
  hostile: withLogo(
    "Hostile",
    svg(
      '<script>window.__owned = 1</script><rect width="60" height="20" style="fill:#146665" onload="window.__owned = 1" onclick="window.__owned = 1"/>' +
        '<set-x:set attributeName="onclick" to="1"/>',
    ),
  ),
};
export const CALLERS = { ...TEST_CALLERS, altered: ["altered"], pale: ["pale"], hostile: ["hostile"], faint: ["faint"] };

export const FIXTURES: Fixtures = {
  tenants: TENANTS,
  nav: { engagements: [{ engagement: "eng_demo", period_id: "2026-10", release_kind: "cumulative", built_at: "2026-10-31T00:00:00Z" }] },
  brand: {
    display_name: "Demo Tenant",
    colors: { primary: "#5a2d82", accent: "#0b6e4f", ink: "#111111", surface: "#ffffff", muted: "#555555" },
    fonts: { font_heading: "Georgia, serif", font_body: "system-ui" },
    footer: "Powered by Stromy",
  },
  profiles: { "eng_demo/2026-10": { release_id: "rel_demo", briefs: [] } },
  recipes: {
    sov_by_theme: () => ({
      key: "sov_by_theme",
      release_id: "rel_demo",
      columns: [
        { name: "theme", type: "VARCHAR" },
        { name: "share", type: "DOUBLE" },
      ],
      rows: [
        { theme: "Grid capacity", share: 42 },
        { theme: "Prices", share: 31 },
        { theme: "Permits", share: 27 },
      ],
      caveats: [{ caveat_id: "cav_demo", text: "Sample data for the kit's tests." }],
      params: { brief_id: "brf_sov" },
    }),
    browse_records: (params) => {
      const page = Number(params.get("page") ?? "1");
      const size = Number(params.get("page_size") ?? "5");
      const rows = documents.slice((page - 1) * size, page * size).map((d) => ({ ...d, total: documents.length }));
      return {
        key: "browse_records",
        release_id: "rel_demo",
        columns: [
          { name: "record_id", type: "VARCHAR" },
          { name: "title", type: "VARCHAR" },
          { name: "outlet", type: "VARCHAR" },
          { name: "total", type: "INTEGER" },
        ],
        rows,
        caveats: [],
        params: { kind: "document", page, page_size: size },
      };
    },
  },
};
