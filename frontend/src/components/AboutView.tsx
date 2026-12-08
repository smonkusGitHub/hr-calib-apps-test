import { GuideIllustration } from "./GuideIllustration";
import { DIMS, SCALE, DEFINITION_PRACTICE } from "../constants";
import { AboutPage, captureGuide } from "./aboutParts";

import { apiRequest } from "../api";
import type { Content, ContentTab } from "../content";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../context";
import { MOVEMENT_COLORS, MOVEMENT_DEFS, MOVEMENT_LABELS, MOVEMENT_ORDER } from "../movement";
import type { View } from "../types";

const AboutPageEditor = lazy(() => import("./AboutPageEditor").then(module => ({ default: module.AboutPageEditor })));

const TABS = [
  { id: "intro", label: "Introduction" },
  { id: "app", label: "The app" },
  { id: "matrix", label: "Calibrate" },
  { id: "curve", label: "Bell curve" },
  { id: "dashboard", label: "Dashboard" },
] as const;



const RATING_PRACTICE = [
  {
    row: "Values",
    cells: [
      "Rarely demonstrates the CPA Australia Way in decisions or interactions.",
      "Shows some understanding of the CPA Australia Way, or only applies it when prompted.",
      "Consistently demonstrates the CPA Australia Way across daily work and interactions.",
      "Strong alignment to the CPA Australia Way and supports others to do the same.",
      "Embodies and champions the CPA Australia Way, inspiring others through actions.",
    ],
  },
  {
    row: "Team",
    cells: [
      "Does not participate effectively in team activities, or detracts from team culture.",
      "Participates in team activities but contribution is inconsistent.",
      "Actively contributes to team outcomes and supportive behaviours.",
      "Positively influences team culture and ways of working, and helps others do the same.",
      "Leads efforts to improve team culture and ways of working.",
    ],
  },
  {
    row: "Leadership",
    cells: [
      "Does not effectively display leadership behaviours or critical leadership practices.",
      "Inconsistent in applying leadership behaviours or critical practices.",
      "Consistently demonstrates effective leadership behaviours and practices.",
      "Works across boundaries to strengthen shared leadership behaviours and practices.",
      "Shapes leadership practices to maximise organisational performance.",
    ],
  },
  {
    row: "Performance",
    cells: [
      "Requires coaching, development and performance management support to deliver goals.",
      "Performance meets baseline standards but varies across some deliverables.",
      "Delivers on goals and outcomes to a good standard.",
      "Sometimes exceeds target expectations and/or achieves stretch outcomes.",
      "Consistently exceeds outcomes and delivers measurable impact across team and the organisation.",
    ],
  },
  {
    row: "Impact",
    cells: [
      "Performance is below baseline expectations and does not meet required deliverables.",
      "Requires frequent guidance and feedback to maintain performance.",
      "Takes initiative to improve own goal attainment or outcomes.",
      "Adapts quickly and contributes ideas that enhance outcomes and impact.",
      "Redefines what is possible and elevates individual, team, and organisational performance outcomes.",
    ],
  },
] as const;

const SCALE_HEADERS = SCALE.map(s => ({ get label() { return s.label; }, n: s.v, color: s.color }));

export function AboutView({ canEdit = false }: { canEdit?: boolean }) {
  const {
    setView,
    aboutAcknowledged,
    acknowledgeAbout,
    aboutGateNotice,
    clearAboutGateNotice,
  } = useApp();
  const article = useRef<HTMLElement>(null);
  const pageActions = useRef<HTMLSpanElement>(null);
  const [editingTabs, setEditingTabs] = useState<ContentTab[]>([]);
  const updateDraftTabs = useCallback((tabs: ContentTab[], selected: string) => { setEditingTabs(tabs); setTab(selected); }, []);
  const [tab, setTab] = useState<string>("intro");
  const [published, setPublished] = useState<Content>({ revision: 0, tabs: [], definitions: [] });
  const [editTab, setEditTab] = useState<ContentTab | null>(null);
  useEffect(() => { let alive = true; apiRequest("/content/about").then(r => r.json()).then(c => { if (alive && Array.isArray(c.tabs)) setPublished(c); }).catch(() => {}); return () => { alive = false; }; }, []);
  const visibleTabs = editTab ? editingTabs : published.tabs;
  const tabs = [...TABS.map(t => ({ ...t, label: visibleTabs.find(p => p.id === t.id)?.label || t.label })), ...visibleTabs.filter(p => !TABS.some(t => t.id === p.id))];
  const custom = published.tabs.find(t => t.id === tab);
  const [readChecked, setReadChecked] = useState(false);

  useEffect(() => {
    if (!aboutGateNotice) return;
    const node = document.getElementById("about-ack");
    node?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [aboutGateNotice]);

  const openWork = (target: View) => {
    if (!aboutAcknowledged) {
      document.getElementById("about-ack")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    setView(target);
  };

  return (
    <div className={`about${editTab ? " about-is-editing" : ""}`}>
      <header className="about-hero">
        <p className="landing-kicker">Leader guide</p>
        <h1 className="about-title">Calibration, PDP, and this app</h1>
        <p className="landing-lead">
          Scannable guidance for end-of-year calibration — not a replacement for PeopleHub, 1:1s, or mid-year check-ins.
        </p>
      </header>

      {aboutGateNotice && !aboutAcknowledged ? (
        <p className="about-gate-banner" role="status">
          Working modules stay locked until you acknowledge this guide below.
          <button type="button" className="about-gate-dismiss" onClick={clearAboutGateNotice}>
            Dismiss
          </button>
        </p>
      ) : null}

      <nav className="about-tabs" aria-label="About sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`about-tab${tab === t.id ? " on" : ""}`}
            disabled={Boolean(editTab) && tab !== t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        <span ref={pageActions} className="about-page-actions">
          {canEdit && !editTab ? <button className="about-tab about-add-page" disabled={published.tabs.length >= 20} onClick={() => {
            const next: ContentTab = { id: `tab-${Date.now()}`, label: "New page", blocks: [], page: { root: { props: {} }, content: [] } };
            setEditingTabs([...published.tabs, next]); setTab(next.id); setEditTab(next);
          }}>+ Add page</button> : null}
        </span>
      </nav>

      {canEdit && !editTab ? <button className="ghost" onClick={() => {
        setEditingTabs(published.tabs); setEditTab(custom || { id: tab, label: tabs.find(t => t.id === tab)?.label || "New page", blocks: [], page: article.current ? captureGuide(article.current) : { root: { props: {} }, content: [] } });
      }}>Edit page</button> : null}
      {canEdit && editTab ? <Suspense fallback={<p role="status">Loading editing tools…</p>}><AboutPageEditor key={editTab.id} initialTab={editTab} pageActionsTarget={pageActions.current} onDraftChange={updateDraftTabs} onPublished={(content, selected) => { setPublished(content); setTab(selected); }} onClose={() => { setEditTab(null); setEditingTabs([]); if (!TABS.some(t => t.id === tab) && !published.tabs.some(t => t.id === tab)) setTab("intro"); }} /></Suspense> : null}
      {!editTab ? <article ref={article} key={tab} className="about-panel">
        {custom ? <AboutPage tab={custom} /> : <>

        {tab === "intro" ? <IntroTab /> : null}
        {tab === "app" ? <AppTab onOpen={() => openWork("matrix")} unlocked={aboutAcknowledged} /> : null}
        {tab === "matrix" ? <MatrixTab onOpen={() => openWork("matrix")} unlocked={aboutAcknowledged} /> : null}
        {tab === "curve" ? <CurveTab onOpen={() => openWork("curve")} unlocked={aboutAcknowledged} /> : null}
        {tab === "dashboard" ? <DashboardTab onOpen={() => openWork("dashboard")} unlocked={aboutAcknowledged} /> : null}
        </>}
      </article> : null}

      {!aboutAcknowledged ? (
        <section id="about-ack" className="about-ack" aria-label="Acknowledge leader guide">
          <label className="about-ack-check">
            <input
              type="checkbox"
              checked={readChecked}
              onChange={(e) => setReadChecked(e.target.checked)}
            />
            <span>I have read the About leader guide and understand how calibration works in this app.</span>
          </label>
          <button
            type="button"
            className="landing-cta landing-cta-primary"
            disabled={!readChecked}
            onClick={() => acknowledgeAbout("matrix")}
          >
            Proceed to Calibrate
          </button>
        </section>
      ) : null}
    </div>
  );
}

function OpenModuleButton({
  label,
  unlocked,
  onOpen,
}: {
  label: string;
  unlocked: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className="landing-cta landing-cta-primary"
      onClick={onOpen}
      title={unlocked ? undefined : "Acknowledge the guide below first"}
    >
      {unlocked ? label : `${label} (acknowledge below)`}
    </button>
  );
}

function IntroTab() {
  return (
    <>
      <h2>Why calibrate</h2>
      <p>
        Individual PDP ratings are a starting point, not the final organisational picture. Calibration is a leadership conversation that makes ratings fair, consistent, and evidence-based across teams — reducing single-source bias and the habit of rating everyone a 3.
      </p>
      <blockquote className="about-quote">
        Calibration supports transparency, accountability, differentiation of high performance, and trust.
      </blockquote>
      <p>
        Performance at CPA Australia is both <strong>what</strong> you deliver and <strong>how</strong> you live the CPA Australia Way through the work you do. This tool is for end-of-year calibration of overall ratings submitted by people leaders. It does not replace regular conversations, mid-year check-ins, or PeopleHub as the PDP system of record.
      </p>

      <h2>What a PDP is</h2>
      <p>
        A Performance and Development Plan (PDP) captures key deliverables for the year and the development that helps people progress. It is enabled by regular conversation and feedback with peers, stakeholders, and the people leader — clear goals and priorities, space to build capability, and ongoing check-ins so there are no surprises at year end.
      </p>
      <ul className="about-list">
        <li><strong>Clear goals</strong> — outcomes aligned to team, department, and functional priorities, and to CPA Australia strategy.</li>
        <li><strong>Space for development</strong> — skills and capability that stretch people in role and for the future.</li>
        <li><strong>Regular check-ins</strong> — weekly or fortnightly 1:1s to review progress, challenges, and support.</li>
        <li><strong>Ongoing feedback</strong> — timely, constructive feedback from others through the year.</li>
      </ul>

      <h2>The rhythm, in plain language</h2>
      <ol className="about-steps">
        <li><strong>Start of year</strong> — identify priorities, set agreed goals and outcomes in PeopleHub, and name development needs that support delivery.</li>
        <li><strong>Through the year</strong> — regular 1:1s; seek and share feedback; capture achievements as work lands.</li>
        <li><strong>Mid-year check-in</strong> — review progress, what is working, and support needed; update goals as priorities change; discuss career aspirations. Comments only — no rating.</li>
        <li><strong>Update goals as work changes</strong> — keep the plan current when priorities or opportunities shift.</li>
        <li><strong>End-of-year review</strong> — reflect on attainment and learnings; rate performance with whole-number ratings on the five-point scale.</li>
        <li><strong>Calibration</strong> — leadership conversation across teams before outcomes are finalised.</li>
        <li><strong>Outcome conversations</strong> — then share results with people. Incentive and remuneration follow later as a decoupled step — this guide is not a pay policy page.</li>
      </ol>

      <h2>How a PDP is structured</h2>
      <p>Every plan balances shared expectations with individual contribution:</p>
      <ul className="about-list">
        <li><strong>Values goal (how)</strong> — live the CPA Australia Way in day-to-day work. Contributes about <strong>25%</strong> of the PDP rating.</li>
        <li><strong>Team or Leadership shared goal</strong> — collective behaviours that enable shared outcomes (team goal for individual contributors; leadership goal for people leaders). Also about <strong>25%</strong>.</li>
        <li><strong>Four performance goals (what)</strong> — the most impactful deliverables for the year, aligned to strategic priorities. Combined about <strong>50%</strong>.</li>
        <li><strong>Two development goals</strong> — capability to build for the current role or career aspirations. <strong>Unweighted</strong> — they do not contribute to the PDP rating.</li>
      </ul>

      <div className="about-okr" aria-hidden="true">
        <div className="about-okr-target">
          <span className="about-okr-ring about-okr-ring-o" />
          <span className="about-okr-ring about-okr-ring-m" />
          <span className="about-okr-ring about-okr-ring-i" />
          <span className="about-okr-arrow" />
        </div>
        <div className="about-okr-rows">
          <div className="about-okr-row about-okr-row-1">
            <span>1</span>
            <div><strong>Objectives</strong><em>Focus area aligned to key priorities</em></div>
          </div>
          <div className="about-okr-row about-okr-row-2">
            <span>2</span>
            <div><strong>Key results</strong><em>The measurable initiatives or outcomes</em></div>
          </div>
          <div className="about-okr-row about-okr-row-3">
            <span>3</span>
            <div><strong>Tasks</strong><em>The steps or activities that will drive progress</em></div>
          </div>
        </div>
        <p className="about-okr-foot">Performance goals define individual focus areas. KPIs measure the impact of our collective effort.</p>
      </div>

      <blockquote className="about-quote">
        Shared goals set the how of culture and collaboration; performance goals set the what of impact. Development sits alongside — important, but not scored into the overall rating.
      </blockquote>

      <h2>The five-point scale</h2>
      <p>The five-point scale is the shared reference for goal and overall ratings. Imported scores are retained as supplied; calculated weighted scores may contain decimals.</p>
      <ol className="about-scale about-scale-rich">
        {SCALE.map(point => <li key={point.v}><span>{point.v}</span><div><strong>{point.label}</strong><em>{point.def}</em></div></li>)}
      </ol>

      <h2>What the goal ratings look like in practice</h2>
      <p>Use this as a shared language when you moderate Values, Team or Leadership, and Performance:</p>
      <div className="about-rating-table-wrap">
        <table className="about-rating-table">
          <thead>
            <tr>
              <th scope="col">Focus</th>
              {SCALE_HEADERS.map((h) => (
                <th key={h.n} scope="col" style={{ borderTopColor: h.color }}>
                  <span className="about-rating-n" style={{ background: h.color }}>{h.n}</span>
                  {h.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RATING_PRACTICE.map((r) => (
              <tr key={r.row}>
                <th scope="row">{r.row}</th>
                {r.cells.map((cell, i) => (
                  <td key={SCALE_HEADERS[i].n} style={{ borderColor: `${SCALE_HEADERS[i].color}55` }}>{DEFINITION_PRACTICE[i + 1]?.[r.row.toLowerCase() as "values" | "team" | "leadership" | "performance"] || cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Why calibrate after leader ratings</h2>
      <p>
        Leaders own the first rating with full-year evidence. Calibration then tests consistency across teams so comparisons are fairer before outcomes are communicated — more leader ownership, less central tendency, clearer differentiation of high performance, and stronger trust in the process.
      </p>
    </>
  );
}

function AppTab({ onOpen, unlocked }: { onOpen: () => void; unlocked: boolean }) {
  return (
    <>
      <h2>Built for collaborative calibration</h2>
      <p>
        This is the leadership workspace for end-of-year calibration: consume ratings already submitted by management teams, moderate with evidence, and leave a clear trail of why outcomes changed. It is designed to remove single-source bias and produce a fairer performance evaluation — the foundation for trusted outcome conversations and, later, fairer recognition and reward decisions.
      </p>
      <blockquote className="about-quote">
        Several leaders, one shared picture. Compare, challenge, and agree together — then take a briefing pack out of the room.
      </blockquote>

      <h2>Security and the right people in view</h2>
      <p>
        Access is scoped so you work the population you are accountable for. Rows for teams below you that are outside your mandate stay redacted — you calibrate your span without browsing the whole organisation. That keeps the conversation focused, confidential, and fair.
      </p>

      <h2>What calibrated leaders leave behind</h2>
      <p>
        Every changed rating requires a written rationale. Open the person drawer to read goals, values, team or leadership commentary, the performance plan, and comments from calibrated leaders — so the next conversation is grounded in evidence, not memory.
      </p>

      <h2>The full working set</h2>
      <ul className="about-list">
        <li><strong>Calibrate</strong> — kanban across the five-point scale, New in role / LOA / other, and Missing data; hover previews; drag or rating control to moderate; pin and resize the details drawer; expand a column when a band is dense.</li>
        <li><strong>Comparison</strong> — the same page’s meeting layout for multi-manager rooms; group by manager, department, or level; moderate together, then return to kanban.</li>
        <li><strong>Curve</strong> — live distribution as you calibrate; filter the population; break out overlays by grouped categories such as department, age band and tenure band; compare target, Leader and Self curves, overall vs calibrated, and this year vs last year.</li>
        <li><strong>Dashboard</strong> — compare rating distributions across organisational and demographic categories, explore manager branches, review movement categories plus No Rating, and drill into high/low performers and people lists.</li>
        <li><strong>Filters and search</strong> — apply chips to focus a session; clear them when the room moves on.</li>
        <li><strong>Changes list</strong> — every moderated rating in scope, with direction and rationale, exportable when you need an audit trail.</li>
        <li><strong>Download report</strong> — printable PDF briefing of the people in view (filterable) for takeaway review after the meeting — ratings, movement, overview, and rationale in one pack.</li>
        <li><strong>Download PDF</strong> (Curve and Dashboard) — a multi-page PDF of the Curve, or of the complete Dashboard (Overview, Movement and Performers, whichever tab is open), for the current review year, view, filters and exclusions. Every page states that context.</li>
        <li><strong>Definitions</strong> — the scale language stays one click away so the room shares the same meaning of 1 through 5.</li>
        <li><strong>Configure</strong> — administrators manage extracts, review years, access and guidance. Categories &amp; bands configures the shared Age and Tenure bands used by filters, Curve and Dashboard.</li>
      </ul>

      <GuideIllustration variant="collaboration" />

      <p>
        Together these surfaces replace ad-hoc spreadsheets and hallway consensus with a single collaborative record — so evaluation is consistent, bias is challenged in the room, and people experience outcomes that feel earned.
      </p>
      <OpenModuleButton label="Open Calibrate" unlocked={unlocked} onOpen={onOpen} />
    </>
  );
}

function MatrixTab({ onOpen, unlocked }: { onOpen: () => void; unlocked: boolean }) {
  return (
    <>
      <h2>Calibrate</h2>
      <p>
        Calibrate is designed to simply and easily consume and modify performance ratings submitted by management teams — the main place leaders work a calibration session and moderate ratings.
      </p>

      <h2>Rating categories and review status</h2>
      <p>
        The five rated columns run from 1 (Underperforming) to 5 (Role modelling). <strong>New in role / LOA / other</strong> contains people excluded from this review and its rated totals. <strong>Missing data</strong> contains people still in the review without a current overall rating. Hiding a category through Categories changes the display, not their data or eligibility. Dashboard Movement combines the two non-rated groups under <strong>No Rating</strong>.
      </p>
      <GuideIllustration variant="kanban" />

      <h2>How to use the kanban</h2>
      <ol className="about-steps">
        <li>Cards are people — hover for a preview; click to open the details drawer (goals, values, team/leadership, rationale, performance plan).</li>
        <li>Drag a card to another column, or use the rating control, to moderate; write a rationale; revert if needed.</li>
        <li>Search, apply Filters with chips, expand a rating column, and pin or resize the drawer as you work.</li>
        <li>Group the view (for example by manager) when several leaders’ people are in scope.</li>
      </ol>

      <h2>Details drawer</h2>
      <p>
        The drawer shows the submitted Overall rating, the Leader calculated rating, the Self rating and LY (the previous overall rating). Self rating is the weighted average of goal self ratings using the supplied goal weights, excluding Development; it is placed in a rating category by rounding half up: below 1.5 is 1, 1.5 to below 2.5 is 2, 2.5 to below 3.5 is 3, 3.5 to below 4.5 is 4, and 4.5 or more is 5. After moderation, Calibrated replaces the main Overall value and shows the original rating and change underneath. Use Edit rating to change a rating and record a rationale. Changed cards have a light orange tint.
      </p>
      <GuideIllustration variant="drawer" />

      <h2>Filters and groupings</h2>
      <p>
        Filters (department, depth, manager, and more) combine with AND after Apply. Chips show what is in force. Grouping helps when you are calibrating across several managers in one room.
      </p>
      <GuideIllustration variant="filters" />
      <GuideIllustration variant="groups" />

      <h2>Comparison — same page, alternate view</h2>
      <p>
        Comparison is not a separate product. Use the Calibrate / Comparison control for a meeting-ready layout — especially when several managers’ people are in the room. Compare and moderate together, then switch back to kanban.
      </p>

      <OpenModuleButton label="Open Calibrate" unlocked={unlocked} onOpen={onOpen} />
    </>
  );
}

function CurveTab({ onOpen, unlocked }: { onOpen: () => void; unlocked: boolean }) {
  return (
    <>
      <h2>Bell curve</h2>
      <p>
        The Curve shows the <strong>shape</strong> of ratings as a smooth distribution — not only individuals in columns. Use it to ask whether the organisation is clustered at 3, or whether differentiation is visible and evidence-based.
      </p>

      <h2>Filtering the population</h2>
      <p>
        Apply the same session Filters you use on Calibrate (department, depth, manager, and more) so the curve reflects the people in the room. Chips show what is in force. Clearing filters returns you to the full organisational picture. Scoped stats at the top of Curve tell you how many people in filter are rated.
      </p>

      <h2>This year vs last year</h2>
      <p>
        Turn on the <strong>Last year</strong> toggle to overlay last year’s distribution as a dotted line on the same chart — for the selected Overall, Calibrated, Leader, Self and breakout curves when the corresponding historical ratings are available. That makes year-on-year drift visible without leaving the page: tighter around 3, more stretch at 4–5, or a shift you need to explain.
      </p>

      <h2>Overall, calibrated and comparison curves</h2>
      <ul className="about-list">
        <li><strong>Overall</strong> — the rating in the extract’s Overall Rating field.</li>
        <li><strong>Calibrated</strong> — the live curve after every moderation; it moves as you work in Calibrate.</li>
        <li><strong>Target curve</strong> — the selected review’s configured target, or the default target when none is configured. Counts are indicative whole-person targets for the current rated population.</li>
        <li><strong>Leader curve</strong> — the manager’s Calculated Overall Rating from the extract.</li>
        <li><strong>Self curve</strong> — calculated from goal self ratings and their supplied weights, excluding Development. A positive-weight goal without a self rating leaves the weighted score unavailable.</li>
        <li><strong>Breakout overlays</strong> — compare grouped categories such as Department, Function, Team, Location, Position level, Employment category/status, Gender, Reporting depth, Age band and Tenure band. Administrators configure Age and Tenure bands under Configure → Categories & bands.</li>
        <li><strong>Percentage / Count</strong> — choose whether the chart plots shares or head counts. Point tooltips always show both the count and the percentage. Current-year lines are solid; last-year lines are dotted in the matching colour. Missing historical scores are omitted from that curve, not treated as zero. Decimal scores (Leader, Self and prior-year ratings) are grouped into rating categories with the shared rule: .5 or more rounds up, anything below .5 rounds down (3.49 is Performing, 3.73 is Advancing, 4.5 is Role modelling). Saved scores stay unchanged.</li>
      </ul>

      <GuideIllustration variant="curve" />

      <blockquote className="about-quote">
        Filter the room, overlay last year, then watch the live curve respond as you moderate — shape and individuals stay in one conversation.
      </blockquote>
      <OpenModuleButton label="Open Curve" unlocked={unlocked} onOpen={onOpen} />
    </>
  );
}


function DashboardTab({ onOpen, unlocked }: { onOpen: () => void; unlocked: boolean }) {
  return (
    <>
      <h2>Dashboard</h2>
      <p>
        Rich insight on demographic and performance metrics to prepare and debrief a calibration session — without replacing Calibrate as the place you moderate individuals.
      </p>
      <ul className="about-list">
        <li><strong>High and low performers</strong> — track both ends of the scale with band charts and expandable commentary.</li>
        <li><strong>Share versus count</strong> — toggle how overview bars are expressed; drill a movement bar to a scrolling people list.</li>
        <li><strong>Changes list and Download report</strong> — audit moderated ratings and take a PDF briefing pack out of the room for follow-up review.</li>
      </ul>

      <h3 className="about-subhead">Overview: performance by category</h3>
      <p>The stacked bar chart compares the current calibrated rating mix across groups. It is not limited to managers: use the grouping dropdown to explore performance by organisational or demographic category. Each coloured segment represents one rating on the five-point scale.</p>
      <p className="about-dashboard-groupings"><strong>Available groupings:</strong> {DIMS.map(d => d === "Tenure" ? "Tenure band" : d === "Depth from CEO" ? "Reporting depth" : d === "Role type" ? "Employment status" : d).join(", ")}.</p>
      <ul className="about-list">
        <li><strong>Share</strong> — the percentage of rated employees within each group. Each group has its own denominator, so you can compare rating mixes across groups of different sizes.</li>
        <li><strong>Count</strong> — the actual number of rated employees in each band. Use this to understand group size alongside the percentage view.</li>
        <li><strong>Rated population</strong> — review exclusions and missing current ratings do not contribute to the five rating bands. Dashboard Movement captures those people separately in No Rating.</li>
        <li><strong>Shared bands</strong> — Age band and Tenure band use the boundaries saved by administrators in Configure → Categories &amp; bands. Employees without those values appear as Not supplied.</li>
        <li><strong>Calibration health and activity</strong> — the right-hand summary shows the current average, the shares at ratings 4–5 and 1–2, rating changes and recorded rationales for the filtered population.</li>
      </ul>
      <p>Session Filters apply across Overview, Movement and Performers. Switching the chart grouping reorganises the same filtered population; it does not change an employee’s rating.</p>

      <h3 className="about-subhead">Manager branches</h3>
      <p>On Overview, group the stacked chart by Manager. Direct reports includes only people reporting directly to each manager. Level 1 compares the full descendant branches beneath managers directly below the organisation head; Level 2 and deeper repeat this at that depth. The manager’s own rating is not included in their own branch. CEO &amp; ELT is a separate single bar for the organisation head and Level 1 executives themselves. Level views omit people without an ancestor at the chosen level and show how many rated employees are covered. Filters apply within branches; each person is counted once.</p>
      <h3 className="about-subhead">How the Movement report works</h3>
      <p>
        Movement compares each person’s <strong>overall rating this year</strong> with their <strong>rating last year</strong>.
        People with a current rating are classified even without history: ratings 1–2 enter Underperforming, 3 enters Consistently performing, and 4–5 enter Emerging performer. These placements describe current performance and do not imply a historical change. Click a bar (or legend chip) to open the people in that category;
        click again to clear the focus. Use the list definitions under each heading when you brief the room.
      </p>
      <p>
        A drop that stays at performing (3) or above is <strong>natural regression</strong>, not underperforming —
        for example 5→4 or 4→3. Rated-category percentages use all currently rated employees in the filtered population, including people without history. The Improved / Flat / Declined badge uses only people with both ratings: it compares lifts (Emerging performer, Breakthrough performer, Lifted to performing, and 4→5 within Sustained high performer) against declines (Underperforming + Falling Star), with a five-percentage-point threshold. No Rating is excluded from both the percentage denominator and this verdict.
      </p>

      <h3 className="about-subhead">Movement categories</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Rated categories appear in this order. No Rating is shown separately as a count at the bottom, with its own people list. Each person belongs to one category.
      </p>
      <ul className="about-list about-move-defs">
        {[...MOVEMENT_ORDER, "noRating" as const].map((key) => (
          <li key={key}>
            <span className="about-move-swatch" style={{ background: MOVEMENT_COLORS[key] }} aria-hidden="true" />
            <span>
              <strong>{MOVEMENT_LABELS[key]}</strong> — {MOVEMENT_DEFS[key]}
            </span>
          </li>
        ))}
      </ul>

      <h3 className="about-subhead">Performers and people lists</h3>
      <p>Performers separates high ratings (4–5) and low ratings (1–2). Select a band to focus its list. Movement opens the people in the selected category, including No Rating. Each list shows the employee’s name, position title and level; expand a row to read commentary and any change rationale. Use the list’s report button to export the people currently selected.</p>

      <GuideIllustration variant="dashboard" />
      <OpenModuleButton label="Open Dashboard" unlocked={unlocked} onOpen={onOpen} />
    </>
  );
}

