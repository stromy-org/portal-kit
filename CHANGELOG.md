# Changelog

All notable changes to `@stromy/portal-kit`. Each release is a tag cut by `release.yml`
from the `version` in `package.json`.

## v0.15.0 — 2026-12-30

Opt-in page compositions let a product choose a briefing or task-desk reading order while
keeping the kit's existing states, controls, tokens and accessibility behavior.

- Added `.pk-compose`, `.pk-compose--briefing` and `.pk-compose--task` with named slots for
  indexes, leads, evidence, queues, work and context. Existing layouts are unchanged.
- Added a demo comparison showing the same fictional content as a briefing and a task desk.
- Added the standalone guest choice recipe to the design guidance. It uses native links and
  buttons and has no portal-kit, login or data dependency.

## v0.14.0 — 2026-12-25

A portal can take its reader's own brand: logo, corner radius, fonts and accent device, beside
the five colours. A portal that passes no such theme renders as before.

- `Brand.theme` (optional): the reader's compiled theme file, as authored, in the
  `/portal/api/brand` answer. The older fields keep their meaning, so a shell on an older kit is
  not affected by a gatekeeper that sends it. `safeTheme` reads the file when it is there and
  drops each malformed field alone.
- `Theme` gains `displayName`, `logo`, `radius`, `fontFiles` and `accentDevice`. `applyTheme` sets
  `--pk-radius`, `data-pk-accent` and, for a dark surface, `data-pk-surface`, and clears what the
  next theme does not say.
- `loadTheme(theme, load)`: fetches the fonts and logos through a loader the shell supplies
  (`ThemeLoader`: a `{sha256, format}` handle in, its bytes out). Bytes that do not match their
  SHA-256 are refused. `GatekeeperClient.asset` is that loader:
  `GET /portal/api/brand/files/<sha256>`. No policy directive changes.
- `useTenantTheme(client, neutral, attempt?)`: the whole sequence in one hook, for a shell. A new
  `attempt` asks again, for a Try again button.
- `AppBar` takes `tenant`: the logo for a light or a dark bar when it reads there, else the
  tenant's name in text. `data-shows` on `.pk-bar__tenant` says which. Without `tenant` the
  markup is unchanged.
- SVG logos are rebuilt from an allow-list of elements, attributes and values. A logo with
  text, an image, a filter or an outside reference is refused, and the name shows instead.
- Every corner in `kit.css` is a share of `--pk-radius`, at the same sizes as before (10, 6, 4,
  3 px and the pill). `--pk-radius-xs`, `--pk-radius-mark` and `--pk-radius-pill` are new.
- A dark surface gets the kit's fixed colours (chart series, stance and warning inks and tints)
  judged against that very surface, and its own hairlines and shadows. This also reaches a
  five-colour brand with a dark surface.
- A theme may use one colour as primary and accent. The second series of a chart then takes one of
  the kit's own colours, so two lines never look the same.
- Muted text that is only just readable on the surface is moved towards the ink until it reads on
  the canvas too. A muted colour that already does is untouched.
- Fix: a primary between 3:1 and 4.5:1 on its surface (the theme's floor is 3:1) no longer gives
  a button text it cannot be read by. `applyTheme` then sets `--pk-on-primary` (the tenant's ink, or
  black or white), the direction a hovered button moves, and `--pk-link` for links. At 4.5:1 and
  above nothing is set and the look is unchanged. A portal's own rule that writes
  `var(--pk-surface)` on `var(--pk-primary)`, or text in `var(--pk-primary)`, should move to these.
- Test kit: `startFakeGatekeeper` takes `callers`, and `fixtures.tenants` gives each tenant a
  theme and files that only its own caller can read. `/__caller/<name>` signs the plain token
  in as that caller. `TEST_TENANTS` and `TEST_CALLERS` are invented tenants (light, dark, dark with
  one colour, and one with no theme) and a caller that spans two.
- `docs/design.md`, the design guidance for portals and hosted pages, ships with the package.

## v0.13.0 — 2026-12-25

A reader with two Microsoft accounts can move to the other one. A fresh tab signs in
silently with the account the browser already holds, which is not always the invited one;
the portal then refused that account and offered only Sign out. The default is unchanged:
a reader with one account still signs in without a click.

- `Session.switchAccount()` opens Microsoft's account picker (`prompt=select_account`) and
  comes back through the redirect page signed in with the account picked there. Nothing
  is signed out.
- `startSession` also returns `chooseAccount`: the same picker for the Sign in page,
  beside the plain `signIn`.
- `AppBar`'s `user` takes `account` (the address signed in with, as the name's tooltip and
  in its accessible text: two accounts of one person share a name) and `onSwitchAccount`
  (a Switch account button beside Sign out, on desktop widths).
- `AccountSwitch`: the line a refused reader sees, "You are signed in as …" with a
  Use another account button, and the `.pk-account` classes.

**A shell moves `preact` with this pin.** The peer is `preact` 11.3.0 (11.1.1 in v0.12.0),
bumped on `main` with `@azure/msal-browser` 5.31.0 and the d3 patch releases since the
last tag. `npm install` refuses a shell that stays on 11.1.1.

## v0.12.0 — 2026-12-10

One app bar and sign-in card for every portal (ORG-PLAN-823). Three shells had each made
their own bar and drifted apart; the bar, its phone layout and the sign-in card now live
here, and a shell passes only its title, links, switch, tools and reader.

- `AppBar`: the product mark and title (`titleAs="h1"` when the bar names the page), the
  views as tabs on a desktop and as a menu naming the current view on a phone, an
  exclusive switch (shown with two or more items), page tools and the reader with Sign
  out. `align="content"` lines the bar up with the page column; `"full"` spans the window.
  Links are real addresses; `onSelect` navigates in the app instead. Colours are the
  tenant theme's `--pk-*` tokens through bar-scoped `--pk-bar-*` variables.
- `SignInCard` and the `.pk-signin` classes, which static pages use too.
- `surfaceTone`, `applySurfaceTone`, `clearSurfaceTone`: a page may hand the bar its own
  background (the campaign reports do). Only an opaque `rgb()` is kept, rebuilt from its
  channels; the root gets `data-pk-tone` and `--pk-tone-bg` through CSSOM, and the bar
  switches to a readable ink. Moved from the client dashboard's `reportTone`.

## v0.11.0 — 2026-12-08

- `Session.reauthenticate()` asks Entra for a fresh sign-in (`prompt=login`) and comes back
  through the redirect page. A service that refuses a sign-in older than its own limit
  (the client dashboard's 8-hour absolute session, ORG-PLAN-789) otherwise left the reader
  stuck: a silent or forced-refresh token keeps the Entra session's original `auth_time`,
  so every retry was refused again.

## v0.10.0 — 2026-12-01

- A page sends at most two recipe calls at once (`recipeConcurrency`, default 2; ORG-PLAN-605
  design.md "Request and render bounds"). Each `within` page has its own two slots; the
  rest wait unsent, in order, so a call's 15 s timeout starts when it is sent and measures
  the service, not the page's own queue (fleet Intel F110, client timer). Leaving the page
  drops the waiting calls without sending them. `nav`, `brand` and `profile` are not held.
  Before this a brief page sent all fifteen together; the reader runs two at a time, so
  the later calls spent their timeout waiting in its queue.
- Fix: a page left while a call was still fetching its token no longer lets that call go
  out and run to its timeout; it ends with the AbortError and never reaches the service.

## v0.9.1 — 2026-11-30

- Fix: the router moves focus to the page heading after a page change only when focus is
  still where the route change left it (the page, `main`, the old heading, or the control
  that was activated). A reader who has already moved to a link or a field while the first
  panel loaded keeps their focus; the title, scroll reset and announcement still run.

## v0.9.0 — 2026-11-29

A finished look for dashboards built on the kit (fleet Intel T84). Every colour is still a
brand token or mixed from one; nothing here names a client brand.

- Design tokens: a spacing scale (`--pk-space-1`…`7`), a type scale (`--pk-text-xs`…`2xl`),
  radii, a soft shadow and derived surfaces (`--pk-canvas`, `--pk-rule-soft`, `--pk-tint`,
  `--pk-tint-strong`), each `color-mix`ed from the theme's ink, surface and primary, so a
  tenant theme re-derives them at runtime. Base headings, links and body type use them.
- Fix: the heading the router focuses after a page change wore the 3 px focus ring on every
  page. An element the keyboard cannot reach (`tabindex="-1"` on a heading, `main`, a table
  caption) no longer draws it; every control keeps its `:focus-visible` ring.
- `PanelFrame` takes `lede`: the question the panel answers, as a subtitle under its title in
  every state. Panels are cards (surface, hairline, soft shadow), with a real title style.
- `KpiGrid` and `Kpi`: headline figures as tiles (label, big tabular number, sublabel),
  still one description list.
- `.pk-tabs` (links or buttons, the current one underlined) and `.pk-segmented` (two to five
  exclusive choices as one pill) classes; `.pk-button--primary`.
- `BarChart` and `LineChart` draw at their figure's measured width (ResizeObserver, 280 to
  1200 px), one viewBox unit per pixel: their 12 px text and bar thickness hold at any panel
  width instead of scaling with it. A given `width` still wins. Bars are a little thinner
  (band padding 0.35).
- The fixed-geometry visuals (stance matrix, quadrant, ladder, hemicycle, swimlanes, network)
  draw at their own size and shrink only on a narrow screen; they no longer scale up.
- `BarChart` takes `oneValue: "stat"`: a chart with exactly one shown value draws as a stat
  (the value large, its name, unit and denominator in words), keeping the figure, summary and
  table. The default stays `bar`; the consumer decides from what the panel means.
- Tables: muted small-caps headers, row hover, tabular numbers. "View the data as a table"
  is a quiet disclosure link.

## v0.8.0 — 2026-11-29

- A cold service is woken, not failed (fleet Intel F126). `GatekeeperClient` treats a
  service that has not answered yet, or not for 20 minutes (`coldAfterMs`), as cold: its
  timeouts, network errors and gateway 502/504 are retried with the long timeout (30 s per
  attempt) until a wake budget runs out, `WAKE_BUDGET_MS` = 90 s by default
  (`wakeBudgetMs`). Before, only the very first call got 30 s and the retries stopped at
  30 s in all, so a scaled-to-zero reader (cold preflight 25.9 s plus a 3.4 s first answer,
  measured 2026-11-29) failed the shell's brand and nav calls with status 0 and a terminal
  "took too long". The service's own answers end the spell: any status but 502/504,
  its typed 503 "unavailable" included, switches the call back to the warm rules.
- `client.wake` and `client.onWake(listener)` report `idle`, `waking` (with its deadline),
  `awake` or `asleep` (the budget ran out). `WakeNotice` renders the waking state as one
  `role="status"` line, and `useWake` reads it in a component. A shell renders
  `WakeNotice` above its views so a cold first view is never a blank page.
- A page left early stops asking (fleet Intel F110, client side). `client.within(signal)`
  is the client bound to one page: its calls end with the AbortError when the signal
  aborts, and a call started after it never reaches the service. `client.root` is the
  unscoped client, stable, for caches that outlive a page. `usePageClient(client, key)`
  aborts the previous page's calls when `key` changes; `pageKey(route, identity)` names a
  page by engagement, period, view and the params that make it another page, so a filter
  or a drawer is not a navigation. Remount the page on the same key.
- The panel's `slow` wording says up to a minute and a half, the wake budget.
- `testkit`: the fake gatekeeper's `asleep` scenario (`/__scenario/asleep?ms=<n>`) holds
  every request, the CORS preflight included, until the service "wakes", so a shell can
  drive its cold first view end to end.

## v0.7.1 — 2026-11-28

- Fix: a `BarChart` row name wider than its column (about 31 characters at the default
  width) ran past the chart's left edge and lost its first letters, as on the hosted
  overview's "Top issues" (fleet Intel T74). The name now wraps onto a second line, and a
  name too long for two lines ends in an ellipsis; rows grow to 40 px only when a name
  wraps. The card, the summary and the data table keep the whole name.

## v0.7.0 — 2026-11-27

- A fresh tab signs in without a click (ORG-PLAN-369 D87). The token cache stays in
  `sessionStorage` (portal-shell decision 5), so a new tab starts with no cached account;
  `startSession` now redirects once per tab with `prompt=none`, and while the Entra session
  lives the account comes back with no prompt. When Entra needs an interaction (no session,
  several accounts, consent) the refusal is the signed-out state: `startSession` returns
  `session: null` and the shell shows its Sign in page. The tab never tries on its own a
  second time, and `signOut()` stops it too, so a real signed-out state keeps its page.
- `AuthOptions.autoSignIn` (default `true`) turns it off; `AuthOptions.storage` injects the
  per-tab marker's storage (`AUTO_SIGNIN_KEY`) in tests.
- The nav contract keeps an engagement's `display_name` (fleet Intel T54), and
  `engagementLabel(entry, position)` gives a shell the label to show: the name, else a
  neutral "Engagement <n>", never the raw engagement id.

## v0.6.1 — 2026-11-17

- Fix: a `Quadrant` point's label could land on a corner word ("Loud allies", or
  "Much attention, positive" in a re-worded quadrant). `placeLabels` takes `obstacles`, fixed
  text already drawn, and the quadrant passes its four corner words.
- Fix: `BarChart` value labels are measured. A long label ("+50.0 pts") was clipped at the
  right edge, and a negative one ran into its row's name; the chart now reserves the room
  its labels need on each side.

## v0.6.0 — 2026-11-17

Visuals for the panels that were tables only (ORG-PLAN-605 VIS):

- `BarChart` diverges when a value is below zero: bars grow left and right of a drawn,
  dashed zero line, the label is signed and sits outside the bar, and a bar below zero is
  `pk-bar--neg` (the opposed colour, repeating what its side and sign already say). The
  summary names the lowest value too. All-positive charts are unchanged.
- `Quadrant` reads any two measures: `xDomain` sets the horizontal scale (default -1 to
  +1) and `words` its axis, ends, corners, sides, card and table wording. The defaults
  still read voice against alignment.

## v0.5.1 — 2026-11-17

- Fix: pressing on a `NetworkGraph` node that is a link (`href`) started a pan and captured
  the pointer, so the node's click never landed. A pan now starts only off a node.

## v0.5.0 — 2026-11-17

Chart marks can be links (ORG-PLAN-605 ENTITY):

- `StanceMatrix` (`rowHref`, `colHref`), `Quadrant` (`href`), `Swimlanes` (`laneHref`) and
  `NetworkGraph` (`href`) take an optional page address per mark. With one, the mark is an
  SVG `<a href>` labelled "open its page" (`aria-current` when selected), so an entity page
  reloads, opens in a new tab and is shared. A plain left click still calls the chart's
  handler and stays in the app; a modified or middle click is left to the browser.
  Without an address a mark is the button it was.
- `followsInApp(event)` is exported for links the satellite draws itself.

## v0.4.0 — 2026-11-17

The interaction layer (ORG-PLAN-605 KIT), one shared module (`interact.tsx`) every chart uses:

- **Mark cards** on `BarChart`, `LineChart`, `Sparkline`, `StanceMatrix`, `Quadrant` and
  `Swimlanes`: value, count, unit and denominator, each given or explicitly "not
  applicable", plus a caveat. They open on hover, a touch tap and keyboard focus (the plot
  is a tab stop; arrows, Home and End step, Escape closes) and are a polite live region. The
  card is placed inside the figure (below the mark near the top, anchored inward at an
  edge) through custom properties set with `style.setProperty`. A `suppressed` figure
  (`BarDatum.suppressed`, `SeriesPoint.suppressed`) appears nowhere: not on the bar, in the
  summary, the card or the table. The native SVG `<title>` tooltips on non-interactive
  marks are replaced by the card.
- **Legend toggles** (`SeriesLegend`, `useToggles`): pressed buttons; `LineChart` shows them
  for two or more series, `BarChart` when `seriesNames` is given. A hidden series stays in
  the table, and the summary says how many are hidden.
- **Zoom and brush** with d3-zoom and d3-brush (new dependencies `d3-zoom`, `d3-brush`,
  `d3-selection`): `LineChart zoomable brushable onRange` and `Swimlanes zoomable`. Zoom is a
  local view (buttons, + / − / 0, shift-arrows, ctrl- or cmd-wheel, pinch); a plain wheel
  scrolls the page. The brush snaps to the chart's dates (`snapRange`) and is reported
  through `onRange`, never applied; native range inputs select the same range from the
  keyboard; "Zoom to range" fits it. Every d3 listener is removed on rerender and unmount.
- **`Sparkline`** for tiles: a labelled image (`sparkSummary`) with a card per period.
- `BarChart` table: the label column has a heading (`labelHeading`, default "Item") and a
  "Count" column when any datum has `n`.
- Browser tests (`e2e/interaction.spec.ts`) under the strict CSP: cards (hover, keyboard,
  touch), toggles, pointer and keyboard brushing, zoom, plain-wheel scroll, axe with every
  rule; negative controls: an inline style and a string-compiled timer are reported, and a
  brush that cannot take the pointer fails the brush assertion.

## v0.3.2 — 2026-11-10

- `NetworkGraph` fits the settled layout to its frame (a small graph no longer sits in a
  corner) and draws node labels with a surface-coloured halo, so an edge passing behind a
  label never strikes it through.

## v0.3.1 — 2026-11-10

- Wrapped labels in the stance matrix headers and swimlane names join their lines with a
  space, so a mark's accessible name contains its visible text (axe
  `label-content-name-mismatch`, found in the portal's full-rule axe run). The visuals
  browser test now runs every axe rule, not only the WCAG tags.

## v0.3.0 — 2026-11-10

- `NetworkGraph`: a navigable actor-issue network / camps graph. CSP spike result: d3-force
  is arithmetic only, run to rest with a fixed random source (deterministic), rendered as
  plain SVG; pan and zoom write the `transform` attribute, never `style`. Zoom (wheel,
  buttons, keys), pan (drag, arrows), labels re-placed per zoom without overlap, neighbourhood
  highlight, solid-blue / dashed-orange / dotted-grey links, table fallback. Browser test
  under the strict CSP in Chromium and WebKit, with a negative control.

## v0.2.0 — 2026-11-10

- New SVG visuals for the V2 design: `StanceMatrix`, `Quadrant` (voice by alignment),
  `StageLadder`, `Hemicycle` and `Swimlanes`. Each is a figure with a summary and a data
  table; stance is blue (for) against orange (against) with a polarity glyph or a shape;
  two-axis charts draw named zero lines; marks are keyboard buttons only when a handler is
  given. New stance tokens `--pk-sup/-opp/-mix` (and tints).
- Layout helpers `wrapLabel`, `placeLabels` (no two labels, or a label and a mark, overlap;
  a label that fits nowhere is left to the table) and `hemicycleSeats`, unit-tested.
- Demo "Visuals" view; browser test: axe (open and closed tables), zero CSP violations,
  keyboard activation.

## v0.1.3 — 2026-11-04

- `PanelFrame` caveat notes are no longer an `<aside>` landmark. A portal page shows many
  panels, and each one carrying caveats added a complementary landmark named "Notes", so
  axe failed the page on `landmark-unique` (found on the first portal's pages). The notes
  are a plain block with their heading; pinned by a test that fails on the old markup.

## v0.1.2 — 2026-11-04

Found by rendering the first portal-shell satellite against the kit:

- `@types/d3-scale` and `@types/d3-shape` are now dependencies, not devDependencies.
  Consumers type-check the kit's TypeScript source, so its type imports are part of its
  public surface; without them a consumer's `tsc` failed on `charts/index.tsx`.
- `scanDist` flags a `client_secret` VALUE (`client_secret=...`, `"client_secret":"..."`),
  no longer the bare word: every real shell bundles MSAL, which names `client_secret` as a
  protocol constant, so the old pattern failed every production build. Test built from
  the exact minified MSAL 5 shape; negative control: the old pattern turns it red.

## v0.1.1 — 2026-11-04

- Every TSX source now names its JSX runtime (`@jsxImportSource preact`). Consumers
  compile the kit from `node_modules`, where their own tsconfig does not apply, so the
  bundler fell back to React's runtime and the consumer build failed on
  `react/jsx-runtime`. Found rendering the portal-shell template; pinned by
  `tests/consumer-jsx.test.ts`, which compiles each file as a consumer would.
- `scripts/premerge-verify.sh`: the merged-tree verifier (org-core, generated agent
  files, version agreement, `npm ci`, typecheck, unit tests).

## v0.1.0 — 2026-11-04

First release (ORG-PLAN-369 P-KIT; design in stromy-org
`plans/ORG-PLAN-369_client-intelligence-platform/portal-shell.md`).

- `contract`: the gatekeeper's nav, brand, profile and recipe shapes, validated at runtime
  by hand-written validators (no eval-probing schema library).
- `client`: `GatekeeperClient` with the token in the header only, GET-only retries with
  jitter and Retry-After, timeouts (longer for the first, cold-start call) and the failure
  taxonomy (denied, unavailable, invalid, auth, network, timeout, contract).
- `auth`: MSAL 5 redirect flow with session storage, the resource tenant's authority and one
  scope; one silent attempt, then a redirect.
- `router`: the URL codec and the page-change contract: scroll reset and h1 focus on a
  forward navigation, scroll restored on back only after render, one announcement.
- `state`: `PanelFrame`, `usePanel` and the state model; numbers only in `ready`.
- `ui`: DataTable, Pagination, a native-dialog Drawer and the announcer.
- `charts`: SVG bar and line charts with a text summary, direct labels and a data table.
- `theme`: token validation, a WCAG contrast guard and `setProperty` application.
- `testkit`: a fake gatekeeper with scenarios, `scanDist` and `strictCspProblems`.
