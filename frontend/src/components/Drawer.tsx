import { CalibrationHistory, CalibrationAttribution, type History } from "./CalibrationHistory";
import { classifyMovement, MOVEMENT_LABELS, MOVEMENT_COLORS, MOVEMENT_DEFS } from "../movement";
import { useCallback, useEffect, useState } from "react";
import { ExpandableEvidence, RationaleTip } from "./RationaleFields";
import { ChoiceMenu } from "./ChoiceMenu";
import { RATIONALE_TEMPLATES, rationaleAutoText, isRationaleAutoText } from "../rationale";
import { EXCLUDED, SCALE } from "../constants";
import { useApp } from "../context";
import { formatRatingDelta, formatWeightPercent, orig, priorRating, prop, ratingDescription, scaleOf, selfRating } from "../selectors";
import type { MouseEvent as ReactMouseEvent } from "react";
import { goalSectionLabel } from "../extractFields";
import { RichComment } from "./RichComment";
import { commentText } from "../richText";
import { PdpPlan, type PlanGoal } from "./PdpPlan";
import { EmployeeDetails } from "./EmployeeDetails";

export function Drawer() {
  const [historicalRequested, setHistorical] = useState(false);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const {
    sessionId, cycleId, view, drawerOpen, setDrawerOpen, drawerW, setDrawerW, selected, selectedId, ratingMenu, setRatingMenu,
    editing, setEditing, draft, setDraft, openSections, setOpenSections,
    setRating, saveRationale, rationaleReason, setRationaleReason, setEligibility, revert, detailError, retryDetails,
  } = useApp();
  const hasLastYearRating = selected?.rating_overall_last_year != null;
  const historical = historicalRequested && hasLastYearRating;
  useEffect(()=>{if(!hasLastYearRating)setHistorical(false)},[hasLastYearRating]);
  const [historyState,setHistoryState]=useState<{employeeId:string|null;historical:boolean;data:History|null}|null>(null);
  const onHistoryLoaded=useCallback((data:History|null)=>setHistoryState({employeeId:selectedId,historical,data}),[selectedId,historical]);
  if (view === "curve" || view === "dashboard" || view === "home" || view === "about") return null;
  if (!drawerOpen) {
    return (
      <button className="primary" title="Open details" onClick={() => setDrawerOpen(true)} style={{ alignSelf: "center", borderRadius: "16px 6px 6px 16px", padding: "18px 9px", fontSize: 11, letterSpacing: ".08em", writingMode: "vertical-rl", transform: "rotate(180deg)" }}>
        Details
      </button>
    );
  }
  const history = selected?.historical_pdp;
  const sel = selected && historical ? {...selected,
    goals:history?.goals || [], objectives:[], review_cycle:history?.cycle || selected.previous_cycle || "Last year",
    rating_overall_current:history?.overall ?? null, rating_overall_calibrated:history?.overall ?? null,
    calculated_rating:history?.calculated ?? null, calculated_self_rating:history?.self_weighted ?? null, self_rating_rounded:history?.self_weighted_rounded ?? null,
    official_rating_overall:null,self_rating_overall:null,rating_overall_last_year:null,
    overall_summary_comments:history?.reviewer_comment ?? null,self_overall:history?.employee_comment ?? null,
    review_excluded:false,rationale:"",can_calibrate:false,can_manage_review:false,
  } : selected;
  const p = sel ? prop(sel) : null;
  const sc = scaleOf(p);
  const movement = sel && !sel.review_excluded && sel.rating_overall_last_year != null ? classifyMovement(priorRating(sel), p) : null;
  const changed = sel ? p !== orig(sel) : false;
  const saved = (sel?.rationale || "").trim();
  const objAvgVals = sel?.objectives.filter((o) => o.rating != null) || [];
  const oAvg = objAvgVals.length ? objAvgVals.reduce((a, o) => a + (o.rating as number), 0) / objAvgVals.length : null;
  const wv = sel?.rating_values, wt = sel?.rating_team_leadership;
  const weighted = sel?.goals ? sel.calculated_rating ?? null : wv == null || wt == null || oAvg == null ? null : 0.25 * wv + 0.25 * wt + 0.5 * oAvg;
  const elig = p != null && p > 2 && wv != null && wv >= 3;
  const needsRationale = changed && sel?.can_calibrate !== false && (editing || !saved);
  const hasSaved = !historical && !!saved && !editing;
  const onResizeStart = (ev: ReactMouseEvent<HTMLDivElement>) => {
    ev.preventDefault();
    const aside = ev.currentTarget.parentElement;
    if (!aside) return;
    const startX = ev.clientX;
    const startW = aside.offsetWidth;
    const move = (e: MouseEvent) => {
      const max = Math.max(360, window.innerWidth - 440);
      setDrawerW(Math.min(max, Math.max(320, startW - (e.clientX - startX))));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const sections: PlanGoal[] = sel
    ? sel.goals ? sel.goals.map((g, i) => ({ key: `goal${i}`, section: g.section || "", title: g.objective_name ? `${goalSectionLabel(g.section)}: ${commentText(g.objective_name)}` : `${goalSectionLabel(g.section)} assessment`,
        weight: g.weight == null ? "No weighting supplied" : `${formatWeightPercent(g.weight)} weighting`, rating: g.rating,
        mgr: g.comments, emp: g.self_comment, metric: g.metric, selfRating: g.self_rating,
        ratingStatus: g.rating_status, selfRatingStatus: g.self_rating_status, category: g.category, commentLabel: g.comment_label })) : [
        { key: "values", section: "My Values Goal", title: "Values goal", weight: "25% weighting", rating: sel.rating_values, mgr: sel.comments_values, emp: sel.self_values },
        { key: "team", section: "My Team Goal", title: "Team or leadership goal", weight: "25% weighting", rating: sel.rating_team_leadership, mgr: sel.comments_team_leadership, emp: sel.self_team },
        ...sel.objectives.map((o, i) => ({ key: `obj${i}`, section: "My Performance Goals", title: o.objective_name, weight: `${formatWeightPercent(o.weight ?? 12.5)} weighting`, rating: o.rating, mgr: o.comments, emp: o.self_comment, metric: o.metric, selfRating: o.self_rating })),
      ]
    : [];
  const facts = sel
    ? [
        { k: "Reports to", v: sel.reports_to, c: "#090D46" },
        { k: "Position level", v: sel.position_level, c: "#090D46" },
        { k: "Reporting depth", v: sel.depth_label, c: "#090D46" },
        { k: "Tenure", v: sel.tenure_years == null ? "Not supplied" : sel.tenure_months != null && sel.tenure_months < 12 ? `${sel.tenure_months} months` : `${sel.tenure_years} years`, c: "#090D46" },
        { k: "Employment", v: sel.employment_status, c: "#090D46" },
        ...[{ k: "Review cycle", v: sel.review_cycle }].filter((fact) => fact.v).map((fact) => ({ ...fact, c: "#090D46" })),
        ...(!sel.goals ? [{ k: "Variable", v: elig ? "Eligible" : "Criteria not met", c: elig ? "#00817E" : "#C47000" }] : []),
      ]
    : [];

  return (
    <aside className="card" style={{ flex: "0 0 auto", flexShrink: 0, position: "relative", width: drawerW != null ? `${drawerW}px` : "clamp(340px,30%,420px)", display: "flex", flexDirection: "column", minHeight: 0, overflow: "hidden", borderRadius: 28 }}>
      <div className="drawer-resize" title="Drag to resize" onMouseDown={onResizeStart}>
        <span />
      </div>
      <div style={{ padding: "16px 18px 13px", display: "flex", gap: 11, borderBottom: "1px solid var(--theme-border)" }}>
        {sel ? (
          <span style={{ flex: 1, display: "flex", gap: 11 }}>
            <span style={{ width: 40, height: 40, borderRadius: 14, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 750, color: sc.ink, background: sc.color }}>{sel.initials}</span>
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 15.5, fontWeight: 750 }}>{sel.employee_name}</span>
              <span className="muted" style={{ fontSize: 11 }}>{sel.employee_id} · {sel.position_title} · {sel.department}</span>
            </span>
          </span>
        ) : (
          <span style={{ flex: 1 }}>
            <span style={{ fontSize: 15.5, fontWeight: 750, display: "block" }}>Details</span>
            <span className="muted" style={{ fontSize: 11 }}>Pinned open until you close it</span>
          </span>
        )}
        <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => { setDrawerOpen(false); setRatingMenu(false); setEditing(false); }}>✕</button>
      </div>
      {sel?.evidence_loaded === false ? <div style={{ padding: 24 }}>
        {detailError ? <><p role="alert">{detailError}</p><button className="ghost" onClick={retryDetails}>Retry details</button></> : <p role="status">Loading assessment details…</p>}
      </div> : sel ? (
        <PdpPlan key={`${sel.employee_id}:${sel.review_cycle || "legacy"}`} goals={sections} calculated={weighted}
          imported={!!sel.goals} openSections={openSections} setOpenSections={setOpenSections} rationaleRequired={needsRationale}
          profile={<EmployeeDetails more={profileExpanded} setMore={setProfileExpanded} employee={sel} facts={facts} />}
          yearControl={hasLastYearRating ? <div className="pdp-year-switch"><span className={!historical?"is-active":""}>TY</span><button type="button" role="switch" aria-label="Show last-year PDP" aria-checked={historical} onClick={()=>setHistorical(v=>!v)}><span/></button><span className={historical?"is-active":""}>LY</span></div> : null}
          summary={<div className="pdp-summary">
          {historical ? <p className="pdp-history-note">{history ? `${history.cycle} PDP` : "No last-year PDP extract available for this employee."}</p> : null}
          {!historical ? <div className="pdp-rating-editor">
            <button className="pdp-edit-rating" aria-haspopup="menu" aria-expanded={!!ratingMenu} disabled={sel.can_calibrate === false && !(sel.can_manage_review && setEligibility)} onClick={() => setRatingMenu(!ratingMenu)}>Edit rating <span aria-hidden="true">⌄</span></button>
                {ratingMenu ? (
                  <div style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 6, zIndex: 60, background: "var(--theme-surface)", borderRadius: 16, padding: 6, boxShadow: "0 2px 6px rgba(9,13,70,.08),0 20px 44px -12px rgba(9,13,70,.36)" }}>
                    {[{ v: -1 as number | null, badge: "Out", ...EXCLUDED }, { v: null as number | null, badge: "—", label: "Missing data", color: "#7B868C", ink: "#ffffff" }, ...SCALE.map((s) => ({ v: s.v as number | null, badge: String(s.v), label: s.label, color: s.color, ink: s.ink }))].map((c) => (
                      <button disabled={c.v === -1 ? !(sel.can_manage_review ?? sel.can_calibrate) || !setEligibility : sel.can_calibrate === false} key={c.badge} onClick={() => { setRatingMenu(false); if (selectedId) { if (c.v === -1) void setEligibility?.(selectedId, true, "Other"); else setRating(selectedId, c.v); } }} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, border: 0, cursor: "pointer", borderRadius: 11, padding: "7px 9px", background: p === c.v ? "var(--theme-canvas)" : "transparent", fontWeight: 650 }}>
                        <span style={{ width: 18, height: 18, borderRadius: 6, display: "grid", placeItems: "center", fontSize: 9.5, fontWeight: 800, color: c.ink, background: c.color }}>{c.badge}</span>
                        {c.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
          : null}
          <div className="pdp-score-surface pdp-ratings-compact" data-calibrated={changed && !sel.review_excluded} aria-label="Year-end rating summary">
            <div className="pdp-ratings-line">
              <div className="pdp-overall-metric">
                <span className="pdp-overall-label">{sel.review_excluded ? "Review status" : changed ? "Calibrated" : "Overall"}</span>
                <strong className={`pdp-overall-value${sel.review_excluded ? " pdp-review-status" : ""}`}>{sel.review_excluded ? EXCLUDED.label : (changed ? p : orig(sel)) ?? "—"}</strong>
              </div>
              <div className="pdp-supporting-rating" title="Leader rating: calculated weighted score supplied in the extract"><span>Leader rating</span><strong>{sel.calculated_rating ?? sel.official_rating_overall ?? "—"}</strong></div>
              <div className="pdp-supporting-rating" title="Self rating: the weighted average of goal self ratings, excluding Development"><span>Self rating</span><strong title={(sel.calculated_self_rating ?? sel.self_rating_overall) != null ? `Raw weighted average ${Number((sel.calculated_self_rating ?? sel.self_rating_overall)!.toFixed(4))}; .5 or more rounds up, below .5 rounds down` : undefined}>{selfRating(sel) ?? "—"}</strong></div>
              {!historical ? <div className="pdp-supporting-rating pdp-last-year" title={sel.rating_overall_last_year != null ? `Last year's overall rating: ${ratingDescription(sel.rating_overall_last_year)}` : "Last year's overall rating"}><span>LY</span><strong>{sel.rating_overall_last_year ?? "—"}</strong></div> : null}
            </div>
            {movement ? <div className="pdp-movement" aria-label="Performance movement" title={MOVEMENT_DEFS[movement]}><span className="pdp-movement-dot" style={{background:MOVEMENT_COLORS[movement]}} aria-hidden="true"/><span>{MOVEMENT_LABELS[movement]}</span></div> : null}
            {changed && !sel.review_excluded ? <div className="pdp-rating-footnote"><span>Original {orig(sel) ?? "—"}{p != null && orig(sel) != null ? ` · ${p > orig(sel)! ? "+" : ""}${formatRatingDelta(p - orig(sel)!)} change` : ""}</span>{sel.can_calibrate !== false ? <button className="ghost" onClick={() => revert(sel.employee_id)}>Undo</button> : null}</div> : null}
            {!hasSaved ? <CalibrationHistory onLoaded={onHistoryLoaded} employeeId={sel.employee_id} sessionId={sessionId} cycleId={cycleId} previousYear={historical} revision={`${selected?.rating_overall_calibrated}:${selected?.rationale}:${selected?.rationale_reason}`}/> : null}
          </div>
          {needsRationale ? (
            <div className="rationale-panel">
              <div className="rationale-heading"><strong>Moderation rationale <span className="rationale-required">Required</span></strong><RationaleTip text="Record evidence for the rating change. Starter wording is editable; replace bracketed prompts with specific results or behaviours. Spelling is checked by your browser." /></div>
              <div className="rationale-reason"><span>Auto text</span><ChoiceMenu label="Rationale reason" value={rationaleReason || ""} options={[{ value: "", label: "Write your own" }, ...RATIONALE_TEMPLATES.map(t => ({ value: t.reason, label: t.reason }))]} onChange={reason => { setRationaleReason?.(reason); const template = RATIONALE_TEMPLATES.find(t => t.reason === reason); if ((!draft.trim() || isRationaleAutoText(draft)) && template) setDraft(rationaleAutoText(reason, p)); }} /></div>
              <ExpandableEvidence label="Rationale" ariaLabel="Moderation rationale" value={draft} onChange={setDraft} placeholder="Explain the evidence behind this change…" />
              <div style={{ display: "flex", gap: 9, marginTop: 9 }}>
                <button className="primary" style={{ fontSize: 11.5 }} onClick={saveRationale}>Save rationale</button>
                <button className="chip" onClick={() => revert(sel.employee_id)}>Undo change</button>
              </div>
            </div>
          ) : null}
          {hasSaved ? (
            <div style={{ borderRadius: 20, padding: "13px 14px", background: "var(--theme-change-background)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 18, height: 18, borderRadius: 999, display: "grid", placeItems: "center", background: "#00BAB5", color: "var(--theme-on-primary)" }}>✓</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--theme-change-text)" }}>Rationale recorded</span>
                {sel.can_calibrate !== false ? <button className="ghost" style={{ marginLeft: "auto", fontSize: 11 }} onClick={() => { setEditing(true); setDraft(sel.rationale); }}>Edit</button> : null}
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 11.5, color: "var(--theme-change-text)" }}>{saved}</p>
              <CalibrationAttribution data={historyState?.employeeId===sel.employee_id && historyState.historical===historical ? historyState.data : null} rationale={saved}/>
            <CalibrationHistory onLoaded={onHistoryLoaded} employeeId={sel.employee_id} sessionId={sessionId} cycleId={cycleId} previousYear={historical} revision={`${selected?.rating_overall_calibrated}:${selected?.rationale}:${selected?.rationale_reason}`}/>
            </div>
          ) : null}
          <div className="metric pdp-overall-comments">
            <div style={{ display: "flex" }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, marginRight: "auto" }}>Overall performance</span>
            </div>
            <div className="pdp-comment pdp-overall-comment"><span>{sel.overall_comment_label || "Manager overall comment"}</span>
              <RichComment value={sel.overall_summary_comments} fallback={sel.goals ? "Not supplied in this extract." : "The manager has not submitted an overall comment."} /></div>
            <div className="pdp-comment pdp-comment-self"><span>Employee overall comment</span>
              <RichComment value={sel.self_overall} fallback={sel.goals ? "Not supplied in this extract." : "The employee has not submitted an overall comment."} /></div>
          </div>
        </div>} />
      ) : (
        <div style={{ flex: 1, display: "grid", placeItems: "center", padding: 28 }}>
          <p className="muted" style={{ textAlign: "center", fontSize: 12.5, fontWeight: 600, maxWidth: "22ch" }}>Select a person in Calibrate to see their profile here</p>
        </div>
      )}
    </aside>
  );
}
