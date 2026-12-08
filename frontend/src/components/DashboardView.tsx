import {themeChartColor} from "../theme";
import { ChoiceMenu } from "./ChoiceMenu";
import { useEffect, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import { DIMS, SCALE } from "../constants";
import { useApp } from "../context";
import { classifyMovement, MOVEMENT_COLORS, MOVEMENT_DEFS, MOVEMENT_LABELS, MOVEMENT_ORDER, summarizeMovement } from "../movement";
import { avgOf, cats, dimVal, employeeNames, orig, priorRating, prop, scaleOf, trendParts, managerBranchGroups } from "../selectors";
import { directReportColumns, directReportHead, OUTSIDE_ROOT_GROUP, parentIndex } from "../hierarchy";
import { MovementIndicator } from "./MovementIndicator";
import type { Dim, Employee } from "../types";
import { ListReportButton } from "./BriefingModal";
import { ChartCanvas, renderChartImage } from "./ChartCanvas";
import { CompletionCard } from "./CompletionCard";
import { dashboardReportBlocks } from "../dashboardReport";
import { downloadReportPdf } from "../reportPdf";

function listRow(
  e: Employee,
  selectedId: string | null,
  expanded: boolean,
  onToggle: () => void,
) {
  const p = e.review_excluded ? null : prop(e);
  const sc = scaleOf(p);
  const t = trendParts(e.rating_overall_last_year, p);
  const overview = (e.overall_summary_comments || "").trim();
  const rationale = (e.rationale || "").trim();
  const changed = p !== orig(e);
  return (
    <div key={e.employee_id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div
        className="list-row"
        onClick={onToggle}
        style={{
          background: "var(--theme-surface-muted)", borderRadius: 15, padding: "8px 10px", cursor: "pointer",
          display: "flex", alignItems: "center", gap: 8,
          outline: selectedId === e.employee_id ? "2px solid var(--theme-accent)" : "none", outlineOffset: 1,
        }}
      >
        <span style={{ width: 26, height: 26, borderRadius: 8, display: "grid", placeItems: "center", fontSize: 9.5, fontWeight: 750, color: sc.ink, background: sc.color }}>{e.initials}</span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <span style={{ fontSize: 12, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.employee_name}</span>
          <span className="muted" title={`${e.position_title} · ${e.position_level}`} style={{ fontSize: 10, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.position_title} · {e.position_level.replace("Level ", "L")}</span>
        </span>
        <span style={{ fontSize: 10, fontWeight: 650, color: "var(--theme-muted-text)" }}>Prior {e.rating_overall_last_year ?? "—"}</span>
        <MovementIndicator movement={t} fontSize={10} />
        <span style={{ fontSize: 10, fontWeight: 750, color: sc.ink, borderRadius: 7, padding: "2px 7px", background: sc.color }}>{p == null ? "—" : p}</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: "var(--theme-muted-text)", width: 12 }} aria-hidden="true">{expanded ? "▴" : "▾"}</span>
      </div>
      {expanded ? (
        <div className="dash-list-expand">
          <div>
            <div className="k">Overall commentary</div>
            <div className={`v${overview ? "" : " missing"}`}>{overview || "No overall summary was submitted."}</div>
          </div>
          {changed ? (
            <div>
              <div className="k">Change rationale</div>
              <div className={`v${rationale ? "" : " missing"}`}>{rationale || "No rationale recorded for this change."}</div>
            </div>
          ) : (
            <div className="v missing">No rating change — rationale not required.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function MoveDef({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [needsToggle, setNeedsToggle] = useState(false);
  useEffect(() => { setOpen(false); setNeedsToggle(false); }, [text]);
  if (!text) return null;
  return (
    <div>
      <p
        ref={(el) => {
          if (!el || open) return;
          const clipped = el.scrollHeight > el.clientHeight + 1;
          if (clipped !== needsToggle) setNeedsToggle(clipped);
        }}
        className={`move-def${open ? " is-open" : ""}`}
      >
        {text}
      </p>
      {needsToggle || open ? (
        <button type="button" className="ghost" style={{ fontSize: 11, marginTop: 4, padding: 0 }} onClick={() => setOpen((v) => !v)}>
          {open ? "Collapse" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}

type HBarItem = {
  key: string;
  label: string;
  value: number;
  color: string;
  selected: boolean;
  onClick: () => void;
};

/** Canvas-free horizontal bars — always visible, CSS-animated. */
function DashHBars({
  items,
  max,
  valueSuffix = "",
  labelWidth = 168,
  spread = false,
}: {
  items: HBarItem[];
  max: number;
  valueSuffix?: string;
  labelWidth?: number;
  /** Fill the parent height and space rows evenly (Movement chart). */
  spread?: boolean;
}) {
  const ceiling = Math.max(max, 1);
  return (
    <div className={`dash-hbars${spread ? " is-spread" : ""}`} role="list">
      {items.map((item, i) => {
        const pct = Math.max(0, Math.min(100, (item.value / ceiling) * 100));
        return (
          <button
            key={item.key}
            type="button"
            role="listitem"
            className={`dash-hbar${item.selected ? " is-on" : ""}`}
            onClick={item.onClick}
            style={{ animationDelay: `${i * 45}ms` }}
            aria-pressed={item.selected}
          >
            <span className="dash-hbar-label" style={{ width: labelWidth }}>{item.label}</span>
            <span className="dash-hbar-track">
              <span
                className="dash-hbar-fill"
                style={{
                  width: `${pct}%`,
                  background: item.color,
                  opacity: item.selected || items.every((x) => !x.selected) ? 1 : 0.35,
                  animationDelay: `${i * 45}ms`,
                }}
              />
            </span>
            <span className="dash-hbar-value">{valueSuffix ? `${item.value}${valueSuffix}` : item.value}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DashboardView() {
  const raw = useApp();
  const ctx = { ...raw, scoped: raw.scoped.filter(e => !e.review_excluded), employees: raw.employees.filter(e => !e.review_excluded) };
  const {
    scoped, dashTab, setDashTab, dashSharePct, setDashSharePct, d1, setD1, hierarchyRoot, comparisonGroups = null,
    dashMoveKey, setDashMoveKey, dashHighRating, setDashHighRating, dashLowRating, setDashLowRating,
    selectedId, reportScope,
  } = ctx;
  const [pdfError, setPdfError] = useState("");
  const [managerLevel, setManagerLevel] = useState("direct");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const avg = avgOf(scoped);
  const calibrated = scoped.filter((e) => prop(e) != null);
  const advancingPct = calibrated.length
    ? Math.round((calibrated.filter((e) => (prop(e) as number) >= 4).length * 1000) / calibrated.length) / 10
    : 0;
  const lowPct = calibrated.length
    ? Math.round((calibrated.filter((e) => (prop(e) as number) <= 2).length * 1000) / calibrated.length) / 10
    : 0;
  let ups = 0, downs = 0, changes = 0, rationaleCount = 0;
  scoped.forEach((e) => {
    const p = prop(e), o = orig(e);
    if (p !== o) changes += 1;
    if ((e.rationale || "").trim()) rationaleCount += 1;
    if (p == null || o == null) return;
    if (p > o) ups += 1;
    if (p < o) downs += 1;
  });
  const movement = summarizeMovement(raw.scoped.map((e) => ({ ly: priorRating(e), cy: prop(e), excluded:e.review_excluded })));
  const legend = MOVEMENT_ORDER.map((key) => ({
    key,
    label: MOVEMENT_LABELS[key],
    value: movement.pct[key],
    count: movement.counts[key],
    color: MOVEMENT_COLORS[key],
  }));

  const managerIds = new Set(raw.employees.flatMap(e => e.ancestor_ids || []));
  const managerLevels = [...new Set(raw.employees.filter(e => managerIds.has(e.employee_id) && e.depth >= 1).map(e => e.depth))].sort((a,b) => a-b);
  const names = employeeNames(raw.employees);
  const hierarchy = parentIndex(raw.employees);
  // "Direct report and descendants": one bar per direct report, covering their whole branch. Same server
  // grouping as Comparison (effective View settings and proxy scopes); the client hierarchy is only a fallback.
  const directBranches = d1 !== "Direct report and descendants" ? null : comparisonGroups ? directReportColumns(scoped, comparisonGroups) : [...scoped.reduce((groups, e) => {
    const head = hierarchyRoot ? directReportHead(e, hierarchyRoot, hierarchy) : null;
    const key = head || "outside";
    if (!groups.has(key)) groups.set(key, { key, label: head ? names.get(head) || head : OUTSIDE_ROOT_GROUP, people: [] as typeof scoped });
    groups.get(key)!.people.push(e);
    return groups;
  }, new Map<string, { key: string; label: string; people: typeof scoped }>()).values()].sort((a, b) => Number(a.key === "outside") - Number(b.key === "outside") || a.label.localeCompare(b.label));
  const branches = directBranches ? directBranches : d1 === "Manager" && managerLevel !== "direct" ? managerLevel === "executive" ? [{key:"executive",label:"CEO & ELT",people:scoped.filter(e => e.depth === 0 || e.depth === 1)}] : managerBranchGroups(raw.employees, scoped, Number(managerLevel)) : null;
  const barCats = branches ? branches.map(b => b.label) : cats(d1, scoped);
  const buckets = branches ? branches.map(b => b.people.filter(e => prop(e) != null)) : barCats.map((c) => scoped.filter((e) => dimVal(e, d1) === c && prop(e) != null));
  const barConfig: ChartConfiguration = {
    type: "bar",
    data: {
      labels: barCats,
      datasets: SCALE.map((s) => ({
        label: `${s.v} ${s.label}`,
        backgroundColor: s.color,
        data: buckets.map((b) => {
          const n = b.filter((e) => prop(e) === s.v).length;
          return dashSharePct ? (b.length ? Math.round((n * 1000) / b.length) / 10 : 0) : n;
        }),
        borderRadius: 5, borderSkipped: false, barPercentage: 0.68, categoryPercentage: 0.72,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeInOutQuart" },
      plugins: { legend: { display: false }, tooltip: {callbacks: {label: context => `${context.dataset.label}: ${context.parsed.y}${dashSharePct ? "%" : " ratings"}`}} },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { display: false } },
        y: { stacked: true, beginAtZero: true, max: dashSharePct ? 100 : undefined, grid: { color: themeChartColor("#EDEFF1") }, border: { display: false }, ticks: { callback: (v) => dashSharePct ? `${v}%` : v } },
      },
    },
  };
  const movePeople = dashMoveKey === "noRating" ? raw.scoped.filter(e => e.review_excluded || prop(e) == null) : scoped.filter(e => classifyMovement(priorRating(e),prop(e)) === dashMoveKey);
  const highBands = dashHighRating ? [dashHighRating] : [5, 4];
  const lowBands = dashLowRating ? [dashLowRating] : [1, 2];
  const highSrc = scoped.filter((e) => highBands.includes(prop(e) as number));
  const lowSrc = scoped.filter((e) => lowBands.includes(prop(e) as number));
  const nameSort = (a: Employee, b: Employee) => a.employee_name.localeCompare(b.employee_name);
  const moveLabel = dashMoveKey ? MOVEMENT_LABELS[dashMoveKey] : "Movement";
  const moveDef = dashMoveKey ? MOVEMENT_DEFS[dashMoveKey] : "";
  const highCounts = [5, 4].map((v) => ({ v, n: scoped.filter((e) => prop(e) === v).length }));
  const lowCounts = [1, 2].map((v) => ({ v, n: scoped.filter((e) => prop(e) === v).length }));

  /** The complete Dashboard (Overview, Movement and Performers) for the authorised, filtered view, whichever tab is open. */
  const downloadPdf = () => {
    const bars = branches ? branches.map((b) => ({ label: b.label, people: b.people })) : barCats.map((c) => ({ label: c, people: scoped.filter((e) => dimVal(e, d1) === c) }));
    let chart: { image: string; aspect: number } | null = null;
    try {
      const printable: ChartConfiguration = { ...barConfig, options: { ...barConfig.options, plugins: { ...barConfig.options?.plugins, legend: { display: true, position: "bottom" } } } };
      chart = { image: renderChartImage(printable, 1400, 700), aspect: 2 };
    } catch { chart = null; }   // tables still carry every value
    const grouping = d1 === "Manager" && managerLevel !== "direct" ? `Manager (${managerLevel === "executive" ? "CEO & ELT" : `level ${managerLevel}`})` : d1;
    const result = downloadReportPdf({
      title: "Calibration dashboard", reviewYear: reportScope?.reviewYear ?? null, view: reportScope?.view ?? null, filters: reportScope?.filters ?? [],
      included: raw.scoped.filter((e) => !e.review_excluded).length, excluded: raw.scoped.filter((e) => e.review_excluded).length, fileSlug: "dashboard",
    }, dashboardReportBlocks({ all: raw.scoped, grouping, bars, chart }));
    setPdfError(result.ok ? "" : `The PDF could not be created: ${result.reason}`);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    setExpandedIds({});
  }, [dashTab, dashMoveKey, dashHighRating, dashLowRating]);

  return (
    <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column", gap: 14 }}>
      <nav className="pill-nav" style={{ background: "var(--theme-surface)", alignSelf: "flex-start", boxShadow: "0 1px 2px rgba(9,13,70,.04),0 14px 34px -16px rgba(9,13,70,.12)" }}>
        {(["overview", "movement", "performers"] as const).map((t) => (
          <button key={t} type="button" className={`dash-tab${dashTab === t ? " on" : ""}`} onClick={() => setDashTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
        <button type="button" className="chip" aria-label="Download Dashboard PDF" title="Overview, Movement and Performers for the current view and filters" onClick={downloadPdf}>Download PDF</button>
      </nav>
      {pdfError ? <p role="alert" className="form-notice error">{pdfError}</p> : null}

      {dashTab === "overview" ? (
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexWrap: "wrap", gap: 14, alignContent: "flex-start" }}>
          <div className="panel panel-brand" style={{ flex: "1 1 100%", minWidth: 0, minHeight: 420 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ marginRight: "auto" }}>
                <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{dashSharePct ? "Rating distribution by share" : "Rating distribution by count"}</h3>
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>{dashSharePct ? "Percentage of rated employees in each band" : "Number of employees in each band"}</p>
              </div>
              <nav className="seg-nav">
                <button type="button" className={`seg-btn${dashSharePct ? " on" : ""}`} title="Show percentage of rated employees" onClick={() => setDashSharePct(true)}>Share</button>
                <button type="button" className={`seg-btn${!dashSharePct ? " on" : ""}`} title="Show number of employees" onClick={() => setDashSharePct(false)}>Count</button>
              </nav>
              <div style={{width:210,maxWidth:"100%"}}><ChoiceMenu label="Dashboard grouping" value={d1} options={DIMS.map(d => ({value:d,label:d === "Tenure" ? "Tenure band" : d === "Depth from CEO" ? "Reporting depth" : d === "Role type" ? "Employment status" : d}))} onChange={value => setD1(value as Dim)} searchable /></div>
              {d1 === "Manager" ? <div style={{width:210,maxWidth:"100%"}}><ChoiceMenu label="Manager level" value={managerLevel} options={[{value:"direct",label:"Direct reports"},{value:"executive",label:"CEO & ELT"},...managerLevels.map(level => ({value:String(level),label:level === 1 ? "Level 1 · below organisation head" : `Level ${level}`}))]} onChange={setManagerLevel} /></div> : null}
            </div>
            {d1 === "Manager" && managerLevel !== "direct" ? <p className="muted" style={{fontSize:11,margin:0}}>{managerLevel === "executive" ? "CEO and Level 1 executives only." : "All descendants of managers at this level."} Showing {buckets.reduce((total,group) => total + group.length,0)} of {calibrated.length} rated employees.</p> : null}
            <div style={{ flex: 1, minHeight: 340, position: "relative" }}>
              <ChartCanvas key={`bar-${dashSharePct}-${d1}-${managerLevel}`} config={barConfig} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--theme-border)", paddingTop: 11 }}>
              {SCALE.map((s) => <span key={s.v} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 650 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: s.color }} />{s.v} {s.label}</span>)}
            </div>
          </div>
          <div className="dash-cards">
            {/* Before review exclusions are removed: the completion denominator includes everyone in scope. */}
            <CompletionCard rows={raw.scoped} reviewYear={reportScope?.reviewYear ?? null}
              renderPerson={(e) => listRow(e, selectedId, !!expandedIds[`completion-${e.employee_id}`], () => toggleExpand(`completion-${e.employee_id}`))} />
            <div className="health-card">
              <span className="health-card-kicker">Calibration health</span>
              <div>
                <span style={{ display: "block", fontSize: 34, fontWeight: 800, lineHeight: 1 }}>{avg == null ? "—" : avg.toFixed(2)}</span>
                <span style={{ display: "block", fontSize: 12.5, fontWeight: 550, color: "#C9CDDE", marginTop: 6, lineHeight: 1.4 }}>
                  Average overall rating across {calibrated.length} calibrated {calibrated.length === 1 ? "person" : "people"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ flex: 1, background: "rgba(255,255,255,.1)", borderRadius: 18, padding: "12px 14px", borderTop: "2px solid var(--theme-primary-text)" }}>
                  <span style={{ display: "block", fontSize: 22, fontWeight: 800 }}>{advancingPct}%</span>
                  <span style={{ display: "block", fontSize: 11, fontWeight: 550, color: "#C9CDDE", marginTop: 4, lineHeight: 1.35 }}>Advancing or role modelling</span>
                </div>
                <div style={{ flex: 1, background: "rgba(255,255,255,.1)", borderRadius: 18, padding: "12px 14px" }}>
                  <span style={{ display: "block", fontSize: 22, fontWeight: 800 }}>{lowPct}%</span>
                  <span style={{ display: "block", fontSize: 11, fontWeight: 550, color: "#C9CDDE", marginTop: 4, lineHeight: 1.35 }}>Varying or underperforming</span>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 11, color: "#A8AEC8", lineHeight: 1.5 }}>Ratings inform eligibility for variable remuneration outcomes.</p>
            </div>
            <div className="panel panel-brand">
              <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>Moderation activity</h3>
              {[
                { label: "Ratings moved up", value: ups, color: "#00BAB5" },
                { label: "Ratings moved down", value: downs, color: "#F59419" },
                { label: "Rationales recorded", value: `${rationaleCount} of ${changes}`, color: themeChartColor("#0A5CC7") },
              ].map((ms) => (
                <div key={ms.label} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--theme-surface-muted)", borderRadius: 18, padding: "11px 13px" }}>
                  <span style={{ width: 9, height: 9, borderRadius: 999, background: ms.color }} />
                  <span style={{ flex: 1, fontSize: 11.5, fontWeight: 650 }}>{ms.label}</span>
                  <span style={{ fontSize: 15, fontWeight: 750, color: ms.color }}>{ms.value}</span>
                </div>
              ))}
              <p className="muted" style={{ margin: 0, fontSize: 10.5, fontWeight: 550, lineHeight: 1.5 }}>Every moderated rating needs a written rationale before ratings lock.</p>
            </div>
          </div>
        </div>
      ) : null}

      {dashTab === "movement" ? (
        <div className="dash-split">
          <div className="panel" style={{ flex: "1 1 460px", minWidth: 280, minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flex: "0 0 auto" }}>
              <div style={{ marginRight: "auto" }}>
                <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>Rating movement vs last year</h3>
                <p className="muted" style={{ margin: 0, fontSize: 11, maxWidth: "52ch" }}>Click a bar to list the people in that group. Click again to return to the full chart. A drop that stays at 3 or above is natural regression, not underperforming.</p>
              </div>
            </div>
            <div className="dash-move-chart">
              <DashHBars
                spread
                max={100}
                valueSuffix="%"
                labelWidth={176}
                items={legend.map((l) => ({
                  key: l.key,
                  label: l.label,
                  value: l.value,
                  color: l.color,
                  selected: dashMoveKey === l.key,
                  onClick: () => setDashMoveKey(dashMoveKey === l.key ? null : l.key),
                }))}
              />
            </div>
            <button type="button" className="movement-no-prior" aria-pressed={dashMoveKey === "noRating"} title="New hires, leave of absence or other exclusions, and employees without a current rating." onClick={() => setDashMoveKey(dashMoveKey === "noRating" ? null : "noRating")}>
              <span><span className="movement-no-prior-dot" />No Rating</span><strong>{movement.noRating}</strong>
            </button>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--theme-border)", paddingTop: 11, flex: "0 0 auto" }}>
              {legend.map((l) => (
                <button key={l.key} type="button" onClick={() => setDashMoveKey(dashMoveKey === l.key ? null : l.key)} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: 0, cursor: "pointer", borderRadius: 999, padding: "6px 10px", fontSize: 10.5, fontWeight: 650, background: dashMoveKey === l.key ? l.color : "var(--theme-surface-muted)", color: dashMoveKey === l.key ? "var(--theme-on-primary)" : "#3A4046" }}>
                  <span style={{ width: 9, height: 9, borderRadius: 3, background: l.color }} />{l.label} · {l.value}%
                </button>
              ))}
            </div>
          </div>
          {dashMoveKey ? (
            <div className="panel" style={{ flex: "1 1 340px", minWidth: 260, minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flex: "0 0 auto" }}>
                <div style={{ marginRight: "auto", minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{moveLabel}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 11 }}>{movePeople.length} people</p>
                  <MoveDef text={moveDef} />
                </div>
                <ListReportButton people={movePeople} chip={moveLabel} />
                <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setDashMoveKey(null)} aria-label="Close people list">✕</button>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7 }}>
                {movePeople.length === 0
                  ? <div className="empty">No one in this group</div>
                  : movePeople.sort((a, b) => (prop(b) || 0) - (prop(a) || 0) || nameSort(a, b)).map((e) =>
                    listRow(e, selectedId, !!expandedIds[e.employee_id], () => toggleExpand(e.employee_id)))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {dashTab === "performers" ? (
        <div className="dash-split">
          {([
            {
              key: "high" as const,
              title: dashHighRating ? SCALE[dashHighRating - 1].label : "Highest performers",
              chip: dashHighRating ? `Highest performers · ${SCALE[dashHighRating - 1].label}` : "Highest performers",
              blurb: dashHighRating
                ? SCALE[dashHighRating - 1].def
                : "People rated Advancing (4) or Role modelling (5). Click a bar to focus one band; click a row for commentary.",
              people: highSrc.sort((a, b) => (prop(b) || 0) - (prop(a) || 0) || nameSort(a, b)),
              counts: highCounts,
              selected: dashHighRating,
              setSelected: setDashHighRating,
            },
            {
              key: "low" as const,
              title: dashLowRating ? SCALE[dashLowRating - 1].label : "Lowest performers",
              chip: dashLowRating ? `Lowest performers · ${SCALE[dashLowRating - 1].label}` : "Lowest performers",
              blurb: dashLowRating
                ? SCALE[dashLowRating - 1].def
                : "People rated Underperforming (1) or Varying (2). Click a bar to focus one band; click a row for commentary.",
              people: lowSrc.sort((a, b) => (prop(a) || 0) - (prop(b) || 0) || nameSort(a, b)),
              counts: lowCounts,
              selected: dashLowRating,
              setSelected: setDashLowRating,
            },
          ]).map((panel) => (
            <div key={panel.key} className="panel" style={{ flex: 1, minWidth: 280, minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flex: "0 0 auto" }}>
                <div style={{ marginRight: "auto", minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{panel.title}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 11 }}>{panel.people.length} people · click a bar to focus the list</p>
                  <MoveDef text={panel.blurb} />
                </div>
                <ListReportButton people={panel.people} chip={panel.chip} />
              </div>
              <div style={{ flex: "0 0 auto", padding: "2px 0 6px" }}>
                <DashHBars
                  max={Math.max(...panel.counts.map((c) => c.n), 1)}
                  labelWidth={148}
                  items={panel.counts.map(({ v, n }) => ({
                    key: String(v),
                    label: `${v}  ${SCALE[v - 1].label}`,
                    value: n,
                    color: SCALE[v - 1].color,
                    selected: panel.selected === v,
                    onClick: () => panel.setSelected(panel.selected === v ? null : v),
                  }))}
                />
              </div>
              <div style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7, borderTop: "1px solid var(--theme-border)", paddingTop: 11 }}>
                {panel.people.length === 0
                  ? <div className="empty">No one in this group</div>
                  : panel.people.map((e) =>
                    listRow(e, selectedId, !!expandedIds[`${panel.key}-${e.employee_id}`], () => toggleExpand(`${panel.key}-${e.employee_id}`)))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
