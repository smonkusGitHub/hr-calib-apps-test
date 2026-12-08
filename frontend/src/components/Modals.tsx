import { Fragment, lazy, Suspense, useEffect, useState } from "react";
import {apiRequest} from "../api";
import {applyDefinitions,type Content,type ContentTab} from "../content";
import {AboutPage} from "./aboutParts";
import {definitionTab,upgradeDefinitionTab} from "./definitionPage";
import { useApp } from "../context";
import { formatScore2dp, orig, prop } from "../selectors";
import { downloadCsv } from "../csv";
import { MovementIndicator } from "./MovementIndicator";

export function Tooltips() {
  const { tip } = useApp();
  if (!tip) return null;
  if (tip.kind === "def") {
    return (
      <div className="tip-def" style={{ left: tip.x, top: tip.y }}>
        <span style={{ fontSize: 11.5, fontWeight: 700 }}>{tip.badge} {tip.label}</span>
        <span style={{ fontSize: 11, color: "#D8DBE8", lineHeight: 1.5 }}>{tip.def}</span>
        <span style={{ fontSize: 10, fontWeight: 750, color: "var(--theme-primary-text)" }}>What this might look like</span>
        <span style={{ fontSize: 11, color: "#D8DBE8", lineHeight: 1.5 }}>{tip.practice}</span>
      </div>
    );
  }
  return (
    <div className="tip-person" style={{ left: tip.x, top: tip.y }}>
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 28, height: 28, borderRadius: 9, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 750, color: tip.ink || "var(--theme-on-primary)", background: tip.color }}>{tip.badge}</span>
        <span style={{ fontSize: 13, fontWeight: 750 }}>{tip.label}</span>
      </span>
      <span className="muted" style={{ fontSize: 11 }}>{tip.role} · {tip.level}</span>
      <span className="muted" style={{ fontSize: 11 }}>Reports to {tip.manager}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <span style={{ fontSize: 10.5, color: "var(--theme-muted-text)" }}>LY {tip.ly}</span>
        {tip.movement ? <MovementIndicator movement={tip.movement} fontSize={11} /> : null}
        <span style={{ fontSize: 11, fontWeight: 750, color: tip.ink || "var(--theme-on-primary)", borderRadius: 7, padding: "2px 8px", background: tip.color }}>{tip.cy}</span>
      </span>
    </div>
  );
}

export function ChangesModal() {
  const { changesOpen, setChangesOpen, scoped, search, select, setDrawerOpen } = useApp();
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!changesOpen) return null;
  const rows = scoped.filter((e) => prop(e) !== orig(e)).map((e) => {
    const o = orig(e), n = prop(e);
    let dirLabel = "No change", dirColor = "#7B868C";
    if (o == null && n != null) { dirLabel = "Rating added"; dirColor = "#00817E"; }
    else if (n == null && o != null) { dirLabel = "Rating removed"; dirColor = "#C47000"; }
    else if (n != null && o != null && n > o) { dirLabel = `Up ${n - o}`; dirColor = "#00817E"; }
    else if (n != null && o != null && n < o) { dirLabel = `Down ${o - n}`; dirColor = "#C47000"; }
    // Raw calculated scores, not categories: the complete weighted self average and the calculated
    // reviewer (leader) score, which is distinct from the officially submitted overall rating.
    const self = e.calculated_self_rating ?? e.self_rating_overall ?? null;
    const leader = e.calculated_rating ?? e.official_rating_overall ?? null;
    return { id: e.employee_id, name: e.employee_name, role: e.position_title, level: e.position_level, manager: e.reports_to, self, leader, orig: o == null ? "—" : o, now: n == null ? "—" : n, dirLabel, dirColor, rationale: (e.rationale || "").trim() };
  }).filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase()));
  rows.sort((a, b) => {
    const key = sort.key as keyof typeof a;
    if (key === "self" || key === "leader") {
      const av = a[key], bv = b[key];
      if (av == null || bv == null) return av == null ? (bv == null ? 0 : 1) : -1;   // missing scores always last
      return (av - bv) * (sort.dir === "asc" ? 1 : -1);
    }
    const av = a[key];
    const bv = b[key];
    if (String(av).toLowerCase() < String(bv).toLowerCase()) return sort.dir === "asc" ? -1 : 1;
    if (String(av).toLowerCase() > String(bv).toLowerCase()) return sort.dir === "asc" ? 1 : -1;
    return 0;
  });
  const headers = [
    ["name", "Employee"], ["role", "Role"], ["level", "Level"], ["manager", "Manager"], ["self", "Overall self rating"], ["leader", "Calculated leader rating"], ["orig", "Original"], ["now", "New"], ["dirLabel", "Movement"],
  ];
  function exportCsv() {
    const header = ["Employee ID", "Employee", "Role", "Level", "Manager", "Overall self rating", "Calculated leader rating", "Original rating", "New rating", "Movement", "Rationale"];
    // Numeric score columns stay numeric: missing scores are empty cells, not text.
    const score = (v: number | null) => v == null ? "" : formatScore2dp(v);
    downloadCsv("moderation-changes.csv", [header, ...rows.map((r) => [r.id, r.name, r.role, r.level, r.manager, score(r.self), score(r.leader), r.orig, r.now, r.dirLabel, r.rationale])]);
  }
  return (
    <div className="overlay" onClick={() => setChangesOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ marginRight: "auto" }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 750 }}>Moderation changes</h2>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{rows.length === 0 ? "No employees have had their rating moderated within the current filters." : rows.length === 1 ? "1 employee has had their rating moderated within the current filters." : `${rows.length} employees have had their rating moderated within the current filters.`}</p>
          </div>
          <button className="chip" onClick={exportCsv} style={{ padding: "9px 15px", fontSize: 12, fontWeight: 700, background: "var(--theme-surface)", color: "var(--theme-text)" }}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.6v8.4M8 10 5.4 7.4M8 10l2.6-2.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M2 11.4v1.6a1.6 1.6 0 0 0 1.6 1.6h8.8a1.6 1.6 0 0 0 1.6-1.6v-1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            Export CSV
          </button>
          <button className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => setChangesOpen(false)}>✕</button>
        </div>
        {rows.length ? (
          <div style={{ overflow: "auto", border: "1.4px solid var(--theme-border)", borderRadius: 18, maxHeight: "62vh" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {headers.map(([key, label]) => (
                    <th key={key} onClick={() => setSort({ key, dir: sort.key === key && sort.dir === "asc" ? "desc" : "asc" })} style={{ cursor: "pointer", textAlign: "left", padding: "9px 12px", fontSize: 10.5, fontWeight: 750, color: "var(--theme-muted-text)", borderBottom: "1.4px solid var(--theme-border)", background: "var(--theme-surface-muted)", position: "sticky", top: 0 }}>{label} {sort.key === key ? (sort.dir === "asc" ? "▲" : "▼") : ""}</th>
                  ))}
                  <th style={{ width: 44, background: "var(--theme-surface-muted)", position: "sticky", top: 0, borderBottom: "1.4px solid var(--theme-border)" }} />
                </tr>
              </thead>
              <tbody>
                {rows.map((cr) => (
                  <Fragment key={cr.id}>
                    <tr className="changes-row" onClick={() => { setChangesOpen(false); select(cr.id); setDrawerOpen(true); }} style={{ cursor: "pointer", borderBottom: "1px solid var(--theme-surface-muted)" }}>
                      <td style={{ padding: "10px 12px", fontSize: 12, fontWeight: 700 }}>{cr.name}</td>
                      <td style={{ padding: "10px 12px", fontSize: 11.5 }}>{cr.role}</td>
                      <td style={{ padding: "10px 12px", fontSize: 11.5 }}>{cr.level}</td>
                      <td style={{ padding: "10px 12px", fontSize: 11.5 }}>{cr.manager}</td>
                      <td style={{ padding: "10px 12px", fontSize: 11.5, fontVariantNumeric: "tabular-nums" }}>{cr.self == null ? "—" : formatScore2dp(cr.self)}</td>
                      <td style={{ padding: "10px 12px", fontSize: 11.5, fontVariantNumeric: "tabular-nums" }}>{cr.leader == null ? "—" : formatScore2dp(cr.leader)}</td>
                      <td style={{ padding: "10px 12px", fontWeight: 700 }}>{cr.orig}</td>
                      <td style={{ padding: "10px 12px", fontWeight: 700 }}>{cr.now}</td>
                      <td style={{ padding: "10px 12px", fontWeight: 700, color: cr.dirColor }}>{cr.dirLabel}</td>
                      <td style={{ padding: 8 }}>
                        <button
                          className="icon-btn"
                          title={open[cr.id] ? "Hide rationale" : (cr.rationale ? "Show rationale" : "No rationale recorded")}
                          style={{ width: 28, height: 28, borderRadius: 9, background: open[cr.id] ? "var(--theme-primary)" : "var(--theme-surface-muted)", color: open[cr.id] ? "var(--theme-on-primary)" : (cr.rationale ? "var(--theme-primary)" : "#C6CCD2") }}
                          onClick={(e) => { e.stopPropagation(); setOpen({ ...open, [cr.id]: !open[cr.id] }); }}
                        >
                          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.2 2.6h9.6c.7 0 1.2.5 1.2 1.2v6.2c0 .7-.5 1.2-1.2 1.2H8.2L5 13.8V11.2H3.2c-.7 0-1.2-.5-1.2-1.2V3.8c0-.7.5-1.2 1.2-1.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M5.2 6h5.6M5.2 8.4h3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
                        </button>
                      </td>
                    </tr>
                    {open[cr.id] ? (
                      <tr>
                        <td colSpan={10} style={{ padding: "0 12px 12px", background: "var(--theme-surface-muted)" }}>
                          <div style={{ background: "var(--theme-surface)", borderRadius: 14, padding: "11px 13px" }}>
                            <span className="muted" style={{ fontSize: 10, fontWeight: 750, letterSpacing: ".04em" }}>RATIONALE</span>
                            <span style={{ display: "block", fontSize: 12, marginTop: 4, color: cr.rationale ? "#3A4046" : "var(--theme-muted-text)" }}>{cr.rationale || "No rationale recorded for this change."}</span>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty" style={{ padding: 22 }}>No moderation changes within the current filters.</div>}
      </div>
    </div>
  );
}

const DefinitionsEditor=lazy(()=>import("./ContentEditor").then(m=>({default:m.ContentEditor})));
export function DefinitionsModal({canEdit=false}:{canEdit?:boolean}) {
  const { defsOpen, setDefsOpen } = useApp();
  const [editing,setEditing]=useState(false);
  if (!defsOpen) return null;
  return (
    <div className="overlay" onClick={() => {if(!editing)setDefsOpen(false);}}>
      <div className="modal definitions-dialog" style={{ maxWidth: editing ? 1560 : 1320 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex" }}>
          <div style={{ marginRight: "auto" }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 750 }}>Rating definitions</h2>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, maxWidth: "62ch" }}>
              Shared goals, performance goals and overall performance all use the five-point scale.
            </p>
          </div>
          {canEdit && !editing ? <button className="ghost" onClick={()=>setEditing(true)}>Edit definitions</button> : null}
          {!editing ? <button type="button" aria-label="Close definitions" className="icon-btn" onClick={()=>setDefsOpen(false)}>Close</button> : null}
        </div>
        {editing ? <Suspense fallback={<p>Opening editor�</p>}><DefinitionsEditor kind="definitions" onClose={()=>setEditing(false)}/></Suspense> : <DefinitionsPage />}
      </div>
    </div>
  );
}


function DefinitionsPage(){
  const [tab,setTab]=useState<ContentTab|null>(null),[error,setError]=useState("");
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let alive=true;
    apiRequest('/content/definitions').then(r=>r.json()).then((content:Content)=>{
      if(alive){applyDefinitions(content.definitions);setTab(upgradeDefinitionTab(content.tabs.find(t=>t.id==='definitions') || content.tabs[0] || definitionTab(content.definitions)));}
    }).catch(e=>{if(alive)setError(e.message);});
    return()=>{alive=false;};
  },[reload]);
  if(error)return <p role="alert">{error}<button className="ghost" onClick={()=>{setError("");setReload(v=>v+1);}}>Retry</button></p>;
  return tab ? <div className="definitions-page about-panel"><AboutPage tab={tab}/></div> : <p role="status">Loading definitions…</p>;
}
