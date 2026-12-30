/**
 * A minimal shell on the kit, for the kit's own browser tests. It signs in with a
 * fixed test token (the auth glue has its own unit tests) and talks to the fake
 * gatekeeper the e2e server starts. It exercises: nav, runtime theme, a chart panel,
 * a paginated record table, view changes (the scroll contract) and every state.
 */

import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

import "../src/styles/kit.css";
import "./demo.css";
import {
  AppBar,
  BarChart,
  byRows,
  createAnnouncer,
  DataTable,
  Drawer,
  type DateRange,
  Hemicycle,
  LineChart,
  NetworkGraph,
  Quadrant,
  StageLadder,
  StanceMatrix,
  Swimlanes,
  GatekeeperClient,
  type Nav,
  Pagination,
  PanelFrame,
  type Route,
  Router,
  Sparkline,
  type Theme,
  usePanel,
  useTenantTheme,
  WakeNotice,
} from "../src/index.ts";

const NEUTRAL: Theme = {
  colors: { primary: "#1f3a5f", accent: "#2f7d6d", ink: "#1b1f24", surface: "#ffffff", muted: "#5c6670" },
  fonts: { font_heading: "system-ui", font_body: "system-ui" },
};

const gate = document.querySelector<HTMLMetaElement>('meta[name="pk-gate"]')?.content ?? "http://127.0.0.1:4401";
const client = new GatekeeperClient({ baseUrl: gate, getToken: async () => "test-token", retries: 3 });
const announce = createAnnouncer();

function Overview({ route, onSettled }: { route: Required<Pick<Route, "engagement" | "period">>; onSettled: () => void }) {
  const [state, retry] = usePanel(
    (signal) => client.recipe(route.engagement, route.period, "sov_by_theme", { brief_id: "brf_sov" }, signal),
    byRows,
    [route.engagement, route.period],
  );
  useEffect(() => {
    if (state.k !== "loading" && state.k !== "slow") onSettled();
  }, [state.k]);
  return (
    <>
      <h1>Overview</h1>
      <PanelFrame title="Share of voice by theme" state={state} retry={retry}>
        {(data) => (
          <BarChart
            caption="Share of voice by theme"
            data={data.rows.map((r, i) => ({ label: String(r.theme), value: Number(r.share), series: i }))}
            format={(v) => `${v}%`}
          />
        )}
      </PanelFrame>
      <div class="demo-spacer" aria-hidden="true" />
    </>
  );
}

function Evidence({ route, onSettled, go }: { route: Route & { engagement: string; period: string }; onSettled: () => void; go: (r: Route) => void }) {
  const page = Number(route.params.page ?? "1");
  const [state, retry] = usePanel(
    (signal) => client.recipe(route.engagement, route.period, "browse_records", { kind: "document", page, page_size: 5 }, signal),
    byRows,
    [route.engagement, route.period, page],
  );
  useEffect(() => {
    if (state.k !== "loading" && state.k !== "slow") onSettled();
  }, [state.k, page]);
  return (
    <>
      <h1>Evidence</h1>
      <PanelFrame title="Documents" state={state} retry={retry}>
        {(data) => (
          <>
            <DataTable caption="Documents" columns={data.columns.filter((c) => c.name !== "total")} rows={data.rows} />
            <Pagination
              page={page}
              pageSize={5}
              total={Number(data.rows[0]?.total ?? 0)}
              onPage={(p) => go({ ...route, params: { ...route.params, page: String(p) } })}
            />
          </>
        )}
      </PanelFrame>
    </>
  );
}

function Visuals() {
  const [row, setRow] = useState<string | undefined>();
  const [col, setCol] = useState<string | undefined>();
  const [lane, setLane] = useState<string | undefined>();
  const [pick, setPick] = useState<string | undefined>();
  return (
    <>
      <h1>Visuals</h1>
      <p role="status" data-picked>{[row, col, lane, pick].filter(Boolean).join(" · ") || "Nothing picked"}</p>
      <StanceMatrix
        caption="Stance by issue"
        rows={[
          { id: "a", label: "Demo Operator", group: "Operators" },
          { id: "b", label: "Demo Regulator", group: "Regulators" },
          { id: "c", label: "Demo Party", group: "Parties" },
        ]}
        cols={[
          { id: "i1", label: "Demo tariffs" },
          { id: "i2", label: "Demo connection queue" },
        ]}
        cells={[
          { row: "a", col: "i1", n: 5, opposed: 5, latest: "2026-10-14" },
          { row: "b", col: "i1", n: 2, supportive: 2 },
          { row: "c", col: "i1", n: 3, supportive: 1, opposed: 1, mixed: 1 },
          { row: "a", col: "i2", n: 1, mixed: 1 },
        ]}
        selectedRow={row}
        selectedCol={col}
        onRow={setRow}
        onCol={setCol}
        onCell={(r, c) => setPick(`${r}/${c}`)}
      />
      <Quadrant
        caption="Voice by alignment"
        points={[
          { id: "a", label: "Demo Operator", alignment: -0.8, voice: 0.45, n: 6, group: "Operators" },
          { id: "b", label: "Demo Regulator", alignment: 0.6, voice: 0.3, n: 4, group: "Regulators" },
          { id: "c", label: "Demo Party", alignment: 0.1, voice: 0.12, n: 2, group: "Parties" },
          { id: "d", label: "Demo Other", alignment: null, voice: 0.1, n: 1 },
        ]}
        selected={pick}
        onSelect={setPick}
      />
      <NetworkGraph
        caption="Demo actor-issue network"
        selected={pick}
        onSelect={setPick}
        nodes={[
          { id: "a", label: "Demo Operator", kind: "actor", group: "Operators", weight: 5 },
          { id: "b", label: "Demo Regulator", kind: "actor", group: "Regulators", weight: 3 },
          { id: "c", label: "Demo Party", kind: "actor", group: "Parties", weight: 2 },
          { id: "i1", label: "Demo tariffs", kind: "issue", weight: 6 },
          { id: "i2", label: "Demo connection queue", kind: "issue", weight: 2 },
        ]}
        edges={[
          { source: "a", target: "i1", polarity: "opposed", weight: 5 },
          { source: "b", target: "i1", polarity: "supportive", weight: 2 },
          { source: "c", target: "i1", polarity: "mixed", weight: 3 },
          { source: "a", target: "i2", polarity: "mixed", weight: 1 },
        ]}
      />
      <StageLadder caption="Where the demo bill stands" steps={["Consultation", "Council advice", "Committee stage", "House vote", "Senate", "In force"]} current={4} />
      <Hemicycle
        caption="Demo vote"
        outcome="Adopted"
        factions={[
          { label: "Demo Party A", seats: 52, vote: "for" },
          { label: "Demo Party B", seats: 40, vote: "against" },
          { label: "Demo Party C", seats: 12, vote: "abstain" },
          { label: "Demo Party D", seats: 6, vote: "absent" },
        ]}
      />
      <Swimlanes
        caption="Demo stories"
        selected={lane}
        onLane={setLane}
        lanes={[
          { id: "s1", label: "Demo decision postponed", events: [{ id: "e1", at: "2026-10-14", size: 3 }, { id: "e2", at: "2026-10-15", size: 1 }, { id: "e3", at: "2026-10-16", kind: "event", label: "Vote" }] },
          { id: "s2", label: "Demo connection queue grows", events: [{ id: "e4", at: "2026-10-12", size: 2 }, { id: "e5", at: "2026-10-20", size: 4 }] },
        ]}
      />
    </>
  );
}

/** The interaction layer (ORG-PLAN-605 KIT): cards, toggles, zoom, brush, sparkline. */
function Interaction() {
  const [range, setRange] = useState<DateRange | null>(null);
  const broken = new URLSearchParams(location.search).get("broken");
  const weeks = ["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"];
  return (
    <div class={broken === "brush" ? "demo-broken-brush" : undefined}>
      <h1>Interaction</h1>
      <p role="status" data-range-picked>
        {range ? `Picked ${range.from} to ${range.to}` : "No range picked"}
      </p>
      <BarChart
        caption="Share of statements by theme"
        format={(v) => `${v}%`}
        unit="share of statements"
        denominator="all statements on the demo brief"
        seriesNames={["Themes", "Small themes"]}
        data={[
          { label: "Grid capacity", value: 42, n: 21, series: 0 },
          { label: "Prices", value: 31, n: 15, series: 0, caveat: "One outlet only." },
          { label: "Permits", value: 27, n: 13, series: 1 },
          { label: "Demo niche", value: 88, n: 3, series: 1, suppressed: "fewer than 10 statements" },
        ]}
      />
      <LineChart
        caption="Documents per week"
        unit="documents"
        denominator={null}
        zoomable
        brushable
        onRange={setRange}
        series={[
          { name: "Grid", points: weeks.map((at, i) => ({ at, value: [3, 5, 4, 8, 6, 9, 7, 10][i]!, n: [3, 5, 4, 8, 6, 9, 7, 10][i]! })) },
          { name: "Prices", points: weeks.map((at, i) => ({ at, value: [1, 2, 2, 3, 5, 4, 6, 5][i]! })) },
        ]}
      />
      <p>
        Documents this period <Sparkline label="Documents per week" unit="documents" points={weeks.map((at, i) => ({ at, value: [4, 7, 6, 11, 11, 13, 13, 15][i]! }))} />
      </p>
      <Swimlanes
        caption="Demo story timeline"
        zoomable
        lanes={[
          { id: "s1", label: "Demo decision postponed", events: [{ id: "e1", at: "2026-10-14", size: 3 }, { id: "e2", at: "2026-10-15", size: 1 }, { id: "e3", at: "2026-10-16", kind: "event", label: "Vote" }] },
          { id: "s2", label: "Demo connection queue grows", events: [{ id: "e4", at: "2026-10-12", size: 2 }, { id: "e5", at: "2026-10-20", size: 4 }] },
        ]}
      />
      <div class="demo-spacer" aria-hidden="true" />
    </div>
  );
}

function Compositions() {
  const [drawer, setDrawer] = useState<"source" | "draft" | null>(null);
  const [reviewed, setReviewed] = useState(false);
  return (
    <div class="demo-compositions">
      <h1>Compositions</h1>
      <p class="demo-intro">Check a source, then review the update it supports. Both drawers return you to the action that opened them.</p>
      <p class="demo-transition" role="status">{reviewed ? "The fictional draft is reviewed." : "The fictional draft is waiting for review."}</p>
      <section class="demo-comparison" aria-labelledby="briefing-title">
        <h2 id="briefing-title">Briefing</h2>
        <div class="pk-compose pk-compose--briefing">
          <nav class="pk-compose__index" aria-label="Brief sections">
            <strong>Brief sections</strong>
            <ul><li><a href="#briefing-lead">Lead finding</a></li><li><a href="#briefing-evidence">Evidence</a></li></ul>
          </nav>
          <article class="pk-compose__lead" id="briefing-lead">
            <p class="pk-panel__lede">Infrastructure · October 2026</p>
            <h2>Grid capacity is the lead constraint</h2>
            <p>Three proposed sites still need a grid connection before construction can start.</p>
          </article>
          <section class="pk-compose__evidence" id="briefing-evidence" aria-labelledby="evidence-title">
            <h3 id="evidence-title">Evidence</h3>
            <p>The October register lists all three sites as awaiting a connection.</p>
            <button type="button" class="pk-button" onClick={() => setDrawer("source")}>View source note</button>
          </section>
          <p class="pk-compose__meta">October 2026 · Fictional register</p>
        </div>
      </section>
      <section class="demo-comparison" aria-labelledby="task-title">
        <h2 id="task-title">Task desk</h2>
        <div class="pk-compose pk-compose--task">
          <aside class="pk-compose__queue" aria-labelledby="queue-title">
            <h3 id="queue-title">Waiting for you</h3>
            <button type="button" class="pk-button pk-button--primary" onClick={() => setDrawer("draft")}>{reviewed ? "Reopen reviewed draft" : "Review the next draft"}</button>
            <p>{reviewed ? "No drafts left to review." : "1 draft to review."}</p>
          </aside>
          <article class="pk-compose__work" aria-labelledby="work-title">
            <p class="pk-panel__lede">To North desk · Draft</p>
            <h3 id="work-title">Grid capacity update</h3>
            <p>All three sites are still waiting for a connection. Shall we check again in November?</p>
            <button type="button" class="pk-button" onClick={() => setDrawer("draft")}>Open draft</button>
          </article>
          <aside class="pk-compose__context" aria-labelledby="context-title">
            <h3 id="context-title">Wave context</h3>
            <p>Scheduled: 4 · Sent: 0 · Replies: unknown</p>
          </aside>
        </div>
      </section>
      <Drawer open={drawer !== null} title={drawer === "source" ? "Source note" : "Review draft"} onClose={() => setDrawer(null)}>
        {drawer === "source" ? (
          <>
            <p>East field, Harbour and Orchard are each listed as awaiting connection. No connection dates were published.</p>
            <p><strong>October 2026</strong> · Grid capacity · 3 supporting records</p>
            <button type="button" class="pk-button" onClick={() => setDrawer(null)}>Return to finding</button>
          </>
        ) : (
          <>
            <p><strong>North desk</strong> · Subject: Grid capacity update</p>
            <p>All three sites are still waiting for a connection. Shall we check again in November?</p><p>Reviewing this draft sends nothing.</p>
            <button type="button" class="pk-button pk-button--primary" onClick={() => { setReviewed(!reviewed); setDrawer(null); }}>{reviewed ? "Undo review" : "Mark as reviewed"}</button>
          </>
        )}
      </Drawer>
    </div>
  );
}

function App() {
  const [route, setRoute] = useState<Route>({ params: {} });
  const [nav, setNav] = useState<Nav | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [router] = useState(() => new Router({ onChange: (r) => setRoute(r), announce }));
  const { tenant } = useTenantTheme(client, NEUTRAL);
  useEffect(() => {
    router.start();
    client.nav().then(setNav, (e: Error) => setProblem(e.name === "GatekeeperError" ? (e as { kind?: string }).kind ?? "error" : "error"));
    return () => router.stop();
  }, []);
  const first = nav?.engagements.find((e) => e.period_id);
  useEffect(() => {
    if (first && !route.engagement) {
      router.navigate({ engagement: first.engagement, period: first.period_id ?? "", view: "overview", params: {} }, { replace: true });
    }
  }, [first?.engagement, route.engagement]);
  const go = (r: Route) => router.navigate(r);
  const settled = (title: string) => () => router.settled(title);
  return (
    <>
      <AppBar
        title="Demo portal"
        tenant={tenant}
        views={
          route.engagement && route.period
            ? {
                label: "Views",
                items: (["overview", "evidence", "visuals", "interaction", "compositions"] as const).map((id) => {
                  const target = { ...route, view: id, params: {} };
                  return { key: id, label: id[0]!.toUpperCase() + id.slice(1), href: router.href(target), current: route.view === id, onSelect: () => go(target) };
                }),
              }
            : undefined
        }
        user={{ who: "Test reader", account: "reader@example.test", onSignOut: () => {}, onSwitchAccount: () => {} }}
      />
      <main id="main">
        <WakeNotice client={client} />
        {problem && <p role="status" data-problem={problem}>The portal could not load ({problem}).</p>}
        {route.engagement && route.period && route.view === "overview" && (
          <Overview route={{ engagement: route.engagement, period: route.period }} onSettled={settled("Overview")} />
        )}
        {route.engagement && route.period && route.view === "evidence" && (
          <Evidence route={{ ...route, engagement: route.engagement, period: route.period }} onSettled={settled("Evidence")} go={go} />
        )}
        {route.engagement && route.period && route.view === "visuals" && <VisualsPage onSettled={settled("Visuals")} />}
        {route.engagement && route.period && route.view === "interaction" && <InteractionPage onSettled={settled("Interaction")} />}
        {route.engagement && route.period && route.view === "compositions" && <CompositionsPage onSettled={settled("Compositions")} />}
      </main>
    </>
  );
}

function VisualsPage({ onSettled }: { onSettled: () => void }) {
  useEffect(onSettled, []);
  return <Visuals />;
}

function InteractionPage({ onSettled }: { onSettled: () => void }) {
  useEffect(onSettled, []);
  return <Interaction />;
}

function CompositionsPage({ onSettled }: { onSettled: () => void }) {
  useEffect(onSettled, []);
  return <Compositions />;
}

const root = document.getElementById("app");
if (root) render(<App />, root);
