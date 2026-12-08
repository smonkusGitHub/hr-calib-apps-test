import {arrangeEmployees} from "../boardArrangement";
import {BoardArrange} from "./BoardArrange";
import { CategoryVisibility } from "./CategoryVisibility";
import { EXCLUDED, MISSING_DATA, PILLS_PER_CELL, SCALE } from "../constants";
import { useApp } from "../context";
import { avgOf, employeeNames, GROUP_OPTIONS, groupCats, groupValue, matchesSearch, orig, prop, scaleOf, trendParts } from "../selectors";
import { directReportColumns, parentIndex } from "../hierarchy";
import { CalibrateLayoutToggle } from "./CalibrateLayoutToggle";

export function ComparisonView() {
  const {
    boardArrangement="recent",simplePills = false, hiddenCategories = [], scoped:rawScoped, group, setGroup, hierarchyRoot, comparisonGroups = null, cell, setCell, dropTarget, setDropTarget, dragId,
    selectedId, select, showDefTip, showPersonTip, hideTip, setRating, setEligibility, search,
  } = useApp();
  const scoped=arrangeEmployees(rawScoped,boardArrangement);
  const names = employeeNames(rawScoped);
  const index = parentIndex(rawScoped);
  // Direct reports plus descendants: columns from the server's authorised hierarchy metadata, so peer
  // proxy teams sit side by side and a direct report hidden in View settings keeps a named column.
  const columns = group === "direct_report" && comparisonGroups ? directReportColumns(scoped, comparisonGroups) : null;
  const columnOf = new Map(columns?.flatMap((c) => c.people.map((e) => [e.employee_id, c.key] as const)));
  const groupOf = (e: (typeof scoped)[number]) => columns ? columnOf.get(e.employee_id) ?? "" : groupValue(e, group, hierarchyRoot, names, index);
  const gcats = columns ? columns.map((c) => c.key) : groupCats(group, scoped, hierarchyRoot);
  const columnInfo = new Map(columns?.map((c) => [c.key, c]));
  const minWidth = 158 + gcats.length * 164;
  const eligible = scoped.filter(e => !e.review_excluded);
  const total = eligible.filter(e => prop(e) != null).length || 1;

  const rows = [
    ...SCALE.slice().reverse().map((s) => ({ ...s, badge: String(s.v), rating: s.v as number | null })),
    ...[...new Set(scoped.map(prop).filter((v): v is number => v != null && !Number.isInteger(v)))].sort((a, b) => b - a).map(v => ({ ...scaleOf(v), badge: String(v), rating: v as number | null, def: "Decimal rating retained from the source extract.", practice: "Choose a calibration category only when you make a moderation decision." })),
    { v: -1, badge: "Out", ...EXCLUDED, rating: null as number | null },
    { v: 0, badge: "—", ...MISSING_DATA, rating: null as number | null },
  ].filter(row => !hiddenCategories.includes(row.v === -1 ? "excluded" : row.rating == null ? "missing" : String(row.rating)));

  return (
    <div className="panel" data-simple-view={simplePills} style={{ flex: 1, minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <CalibrateLayoutToggle />
        <div style={{ marginLeft: "auto", position: "relative" }}>
          <select className="select" aria-label="Group comparison" value={group} onChange={(e) => { const next = GROUP_OPTIONS.find((o) => o.value === e.target.value); if (next) { setGroup(next.value); setCell(null); } }}>
            {GROUP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <BoardArrange/><CategoryVisibility />
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, minWidth, position: "sticky", top: 0, zIndex: 12, background: "var(--theme-surface)", paddingBottom: 4 }}>
          <div style={{ flex: "0 0 150px" }} />
          {gcats.map((c) => {
            const set = scoped.filter((e) => groupOf(e) === c);
            const a = avgOf(set);
            return (
              <div key={c} data-testid="comparison-column" style={{ flex: 1, minWidth: 156, background: "var(--theme-surface-muted)", borderRadius: 16, padding: "9px 12px" }}>
                <span style={{ fontSize: 12, fontWeight: 700, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{columnInfo.get(c)?.label ?? c}</span>
                {columnInfo.get(c)?.hidden ? <span className="muted" style={{ fontSize: 10.5, display: "block" }}>Own record hidden in this view</span> : null}
                <span className="muted" style={{ fontSize: 10.5, fontWeight: 600 }}>{set.filter(e => !e.review_excluded && prop(e) != null).length} eligible rated · {set.filter(e => e.review_excluded).length} excluded · avg {a == null ? "—" : a.toFixed(2)}</span>
              </div>
            );
          })}
        </div>
        {!rows.length ? <div className="empty">All categories are hidden. Use Categories to show them.</div> : null}
        {rows.map((row) => {
          const rowSet = scoped.filter(e => row.v === -1 ? e.review_excluded : !e.review_excluded && prop(e) === row.rating);
          const pct = Math.round((rowSet.length * 1000) / total) / 10;
          const bar = Math.round((rowSet.length * 100) / total);
          return (
            <div key={row.badge} style={{ display: "flex", gap: 8, minWidth }}>
              <div style={{ flex: "0 0 150px", borderRadius: 18, padding: "11px 12px", background: row.soft, cursor: "help", display: "flex", flexDirection: "column", gap: 6 }} onMouseEnter={(e) => showDefTip(e, row.badge, row.label, row.def, row.practice)} onMouseLeave={hideTip}>
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span style={{ width: 21, height: 21, borderRadius: 7, display: "grid", placeItems: "center", fontSize: 10.5, fontWeight: 800, color: row.ink || "var(--theme-on-primary)", background: row.color }}>{row.badge}</span>
                  <span style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.2 }}>{row.label}</span>
                </div>
                <span className="muted" style={{ fontSize: 10, fontWeight: 600 }}>{rowSet.length} people{row.rating == null ? "" : ` · ${pct}%`}</span>
                <div style={{ height: 4, borderRadius: 999, background: "rgba(255,255,255,.85)", overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", borderRadius: 999, background: row.color, width: `${bar}%` }} />
                </div>
              </div>
              {gcats.map((c) => {
                const set = rowSet.filter((e) => groupOf(e) === c);
                const denominator = eligible.filter(e => groupOf(e) === c && prop(e) != null).length;
                const groupPct = denominator ? Math.round(set.length * 1000 / denominator) / 10 : 0;
                const key = `${row.badge}|${c}`;
                const exp = cell === key;
                const shown = exp ? set : set.slice(0, PILLS_PER_CELL);
                const hot = dropTarget === key;
                return (
                  <div
                    key={key}
                    data-review-category={row.v === -1 ? "excluded" : row.rating == null ? "missing" : String(row.rating)}
                    onClick={() => setCell(exp ? null : key)}
                    onDragOver={(e) => e.preventDefault()}
                    onDragEnter={() => setDropTarget(key)}
                    onDragLeave={() => { if (dropTarget === key) setDropTarget(null); }}
                    onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const id = dragId.current; dragId.current = null; if (id && (row.rating == null || Number.isInteger(row.rating))) row.v === -1 ? void setEligibility?.(id, true, "Other") : setRating(id, row.rating); setDropTarget(null); }}
                    style={{ flex: 1, minWidth: 156, borderRadius: 18, padding: 9, display: "flex", flexWrap: "wrap", gap: 5, alignContent: "flex-start", cursor: "pointer", background: hot ? row.soft : "var(--theme-surface-muted)", boxShadow: hot ? `inset 0 0 0 2px ${row.color}` : "none", minHeight: 70, maxHeight: exp ? 340 : undefined, overflowY: exp ? "auto" : "hidden" }}
                  >
                    <span className="comparison-percentage" title={`${set.length} ${set.length === 1 ? "person" : "people"}${row.rating == null ? " · Outside rated denominator" : ` · ${groupPct}% of ${denominator} rated`}`}><span>{row.rating == null ? "—" : `${groupPct}%`}</span><span className="comparison-stat-divider" aria-hidden="true">|</span><span aria-label={`${set.length} people`}>{set.length}</span></span>
                    {shown.map((e) => {
                      const p = prop(e);
                      const sc = scaleOf(p);
                      const t = trendParts(e.rating_overall_last_year, p);
                      return (
                        <span
                          key={e.employee_id}
                          id={`emp-card-${e.employee_id}`} className="person-pill"
                          data-calibrated={p !== orig(e)}
                          title={p !== orig(e) ? "Calibrated rating changed" : undefined}
                          draggable={(e.can_manage_review ?? e.can_calibrate) !== false}
                          onDragStart={(ev) => { ev.stopPropagation(); dragId.current = e.employee_id; ev.dataTransfer.setData("text/plain", e.employee_id); }}
                          onDragEnd={() => { dragId.current = null; setDropTarget(null); }}
                          onClick={(ev) => { ev.stopPropagation(); select(e.employee_id); }}
                          onMouseEnter={(ev) => showPersonTip(e, ev)}
                          onMouseLeave={hideTip}
                          style={{ opacity: matchesSearch(e, search) ? 1 : 0.22, outline: selectedId === e.employee_id ? "2px solid var(--theme-accent)" : "0px solid transparent" }}
                        >
                          <span style={{ width: 16, height: 16, borderRadius: 999, display: "grid", placeItems: "center", fontSize: 9, lineHeight: "16px", flexShrink: 0, fontWeight: 800, color: sc.ink, background: sc.color }}>{e.initials}</span>
                          <span style={{ fontSize: 11.5, lineHeight: "16px", minWidth: 0, fontWeight: 650, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "9em" }}>{e.short_name}</span>
                          <span className={`person-pill-trend${t.d === 0 ? " movement-no-change" : ""}`} role="img" title={t.tooltip} aria-label={t.ariaLabel} style={{ fontSize: 11, lineHeight: "16px", flexShrink: 0, fontWeight: 800, color: t.varColor, ...(t.d === 0 ? { background: t.varBg } : {}) }}>{t.d == null ? "–" : t.d > 0 ? "▲" : t.d < 0 ? "▼" : "="}</span>
                        </span>
                      );
                    })}
                    {!exp && set.length > PILLS_PER_CELL ? <span style={{ display: "inline-flex", alignItems: "center", height: 24, borderRadius: 999, padding: "0 10px", fontSize: 10.5, fontWeight: 750, background: "var(--theme-surface)", border: "1.3px dashed #C6CCD2" }}>+{set.length - PILLS_PER_CELL} more</span> : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
