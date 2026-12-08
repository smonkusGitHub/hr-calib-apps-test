import { ChoiceMenu } from "./ChoiceMenu";
import { useEffect, useRef } from "react";
import { FilterValues, conditionChoices, activeFilter } from "./FilterValues";
import { SCALE } from "../constants";
import { useApp } from "../context";
import { availableFilters, filterChipLabel, orig, prop } from "../selectors";
import type { FilterRow } from "../types";

export function Toolbar() {
  const ctx = useApp();
  const filterRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ctx.filterPanelOpen) return;
    const click = (event: PointerEvent) => { if (!filterRoot.current?.contains(event.target as Node)) ctx.setFilterPanelOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") ctx.setFilterPanelOpen(false); };
    document.addEventListener("pointerdown", click); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", click); document.removeEventListener("keydown", key); };
  }, [ctx.filterPanelOpen, ctx.setFilterPanelOpen]);
  const {
    view, search, setSearch, scoped, employees, filters, filterDraft, setFilterDraft,
    filterPanelOpen, setFilterPanelOpen, applyFilters, clearFilters, removeFilter, setChangesOpen,
  } = ctx;
  const FILTER_FIELDS = availableFilters(employees);
  if (view === "home" || view === "about") return null;

  const eligible = scoped.filter(e => !e.review_excluded);
  let changes = 0;
  eligible.forEach((e) => { if (prop(e) !== orig(e)) changes += 1; });
  const changeChips = SCALE.map((s) => {
    const now = eligible.filter((e) => prop(e) === s.v).length;
    const was = eligible.filter((e) => orig(e) === s.v).length;
    const net = now - was;
    return { v: s.v, color: s.color, net: net === 0 ? "±0" : net > 0 ? `+${net}` : String(net), netColor: net === 0 ? "#7B868C" : net > 0 ? "#00817E" : "#C47000" };
  });
  const applied = filters.filter(activeFilter);
  const used = filterDraft.map((r) => r.field).filter(Boolean);
  const showAdd = FILTER_FIELDS.some((f) => !used.includes(f.key)) && !filterDraft.some((r) => !r.field);
  const totalRoles = employees.length;
  const visibleNote = applied.length
    ? `${scoped.length} of ${totalRoles} roles visible`
    : `${scoped.length} roles visible`;
  const excludedPeople = scoped.filter(e => e.review_excluded);
  const excludedCount = excludedPeople.length;
  const reasons = Object.entries(excludedPeople.reduce<Record<string, number>>((acc, e) => {
    const reason = (e.exclusion_reason || "").trim() || "No reason recorded";
    acc[reason] = (acc[reason] || 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const countsExplanation = [
    `Roles visible: ${scoped.length} of the ${totalRoles} employee records your account is authorised to see${applied.length ? " match the current filters" : ""}.`,
    `Excluded: ${excludedCount} of these are excluded from this review and its metrics${reasons.length ? ` (${reasons.map(([reason, n]) => `${reason}: ${n}`).join("; ")})` : ""}. They stay visible and their evidence is retained.`,
    "Access restrictions are different: people outside your authorised teams are never loaded or counted here.",
  ].join(" ");

  function patch(id: string, patch: Partial<FilterRow>) {
    setFilterDraft(filterDraft.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  return (
    <header className="card" style={{ flex: "0 0 auto", padding: "13px 16px", display: "flex", flexDirection: "column", gap: 11 }}>
      <div id="toolbarRow" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div id="toolbarControls" style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" style={{ position: "absolute", left: 13, pointerEvents: "none" }}>
              <circle cx="7" cy="7" r="4.9" stroke="var(--theme-muted-text)" strokeWidth="1.5" />
              <path d="M10.7 10.7 L14 14" stroke="var(--theme-muted-text)" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input className="search" placeholder="Search name, title or ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            {search ? (
              <button type="button" className="icon-btn" title="Clear search" onClick={() => setSearch("")} style={{ position: "absolute", right: 8, width: 16, height: 16, fontSize: 9, fontWeight: 700 }}>✕</button>
            ) : null}
          </div>
          <div ref={filterRoot} style={{ position: "relative" }}>
            <button
              type="button"
              className="chip"
              onClick={() => {
                if (filterPanelOpen) setFilterPanelOpen(false);
                else {
                  setFilterDraft(filters.length ? filters.map((f) => ({ ...f, values: [...f.values] })) : [{ id: `f${Date.now()}`, field: "", op: "any", values: [] }]);
                  setFilterPanelOpen(true);
                }
              }}
              style={{ borderColor: filterPanelOpen || applied.length ? "var(--theme-accent)" : "var(--theme-border)", background: applied.length ? "#EAF0FB" : "var(--theme-surface-muted)", padding: "9px 14px", fontSize: 12.5 }}
            >
              Filters
              {applied.length ? <span style={{ width: 16, height: 16, borderRadius: 999, background: "var(--theme-accent)", color: "var(--theme-on-primary)", fontSize: 9.5, fontWeight: 800, display: "grid", placeItems: "center" }}>{applied.length}</span> : null}
              <span style={{ fontSize: 9, color: "var(--theme-muted-text)" }}>▼</span>
            </button>
            {filterPanelOpen ? (
              <div style={{ position: "absolute", top: "100%", left: 0, marginTop: 8, zIndex: 60, width: "min(420px,calc(100vw - 32px))", boxSizing: "border-box", maxHeight: "min(72vh,560px)", overflowY: "auto", background: "var(--theme-surface)", borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 10, boxShadow: "0 2px 6px rgba(9,13,70,.08),0 20px 44px -12px rgba(9,13,70,.36)" }}>
                <button className="icon-btn" style={{alignSelf:"flex-end",width:24,height:24}} aria-label="Close filters" onClick={() => setFilterPanelOpen(false)}>×</button>
                <span className="muted" style={{ fontSize: 10, fontWeight: 550 }}>Select a field, set the values, then add another filter. Rows combine with AND.</span>
                {filterDraft.map((row, i) => {
                  const spec = FILTER_FIELDS.find((f) => f.key === row.field);
                  const fieldOptions = FILTER_FIELDS.filter((f) => f.key === row.field || !used.includes(f.key));
                  return (
                    <div key={row.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {i > 0 ? <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: ".08em", color: "var(--theme-muted-text)" }}>AND</span> : null}
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <ChoiceMenu label="Filter field" value={row.field} options={fieldOptions.map(f => ({value:f.key,label:f.label}))} onChange={field => patch(row.id, {field, op:"any", values:[]})} placeholder="Choose a field" searchable />
                        {row.field ? <ChoiceMenu label="Filter condition" value={row.op} options={conditionChoices(row.field)} onChange={op => patch(row.id, {op:op as FilterRow["op"]})} /> : null}
                        <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setFilterDraft(filterDraft.filter((r) => r.id !== row.id))}>✕</button>
                      </div>
                      {spec ? <FilterValues key={`${row.id}:${row.field}:${row.op}`} spec={spec} row={row} onChange={values => patch(row.id, { values })} /> : null}
                    </div>
                  );
                })}
                <div style={{ display: "flex", alignItems: "center", gap: 8, borderTop: "1px solid var(--theme-border)", paddingTop: 12 }}>
                  {showAdd ? <button type="button" className="ghost" style={{ fontSize: 12 }} onClick={() => setFilterDraft([...filterDraft, { id: `f${Date.now()}`, field: "", op: "any", values: [] }])}>+ Add filter</button> : null}
                  <button type="button" className="primary" style={{ marginLeft: "auto", fontSize: 12 }} onClick={applyFilters}>Apply</button>
                </div>
              </div>
            ) : null}
          </div>
          <span className="toolbar-footnote" tabIndex={0} title={countsExplanation} aria-label={`${visibleNote} · ${excludedCount} excluded. ${countsExplanation}`}>{visibleNote} · {excludedCount} excluded</span>
        </div>
        <div id="toolbarMetrics" style={{ display: "flex", gap: 9, flex: 1, minWidth: 0 }}>
          <div className="metric" style={{ flex: 1, minWidth: 220, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span className="muted" style={{ fontSize: 10.5, fontWeight: 650 }}>Total changes</span>
              <span style={{ fontSize: 19, fontWeight: 750, color: changes === 0 ? "var(--theme-primary)" : "#F59419" }}>{changes === 0 ? "0" : `+${changes}`}</span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>
              {changeChips.map((c) => (
                <div key={c.v} style={{ display: "flex", alignItems: "center", gap: 5, background: "var(--theme-surface)", borderRadius: 999, padding: "5px 9px", boxShadow: "0 1px 2px rgba(9,13,70,.05)" }}>
                  <span style={{ width: 7, height: 7, borderRadius: 999, background: c.color }} />
                  <span style={{ fontSize: 10.5, fontWeight: 700 }}>{c.v}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: c.netColor }}>{c.net}</span>
                </div>
              ))}
            </div>
            <button type="button" className="icon-btn" title="View all moderation changes" onClick={() => setChangesOpen(true)} style={{ width: 26, height: 26, background: "var(--theme-surface)", color: "var(--theme-text)" }}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M2 8h12M2 12h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            </button>
          </div>
        </div>
      </div>
      {applied.length ? (
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
          {applied.map((f) => (
            <button key={f.id} type="button" className="chip" onClick={() => removeFilter(f.id)}>
              {filterChipLabel(f, employees)}
              <span style={{ width: 15, height: 15, borderRadius: 999, background: "var(--theme-border)", fontSize: 9, fontWeight: 800, display: "grid", placeItems: "center" }}>✕</span>
            </button>
          ))}
          <button type="button" className="ghost" style={{ fontSize: 11 }} onClick={clearFilters}>Clear all</button>
        </div>
      ) : null}
    </header>
  );
}
