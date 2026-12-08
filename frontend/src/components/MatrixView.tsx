import {arrangeEmployees} from "../boardArrangement";
import {BoardArrange} from "./BoardArrange";
import { CategoryVisibility } from "./CategoryVisibility";
import { EXCLUDED, MISSING_DATA, SCALE } from "../constants";
import { useApp } from "../context";
import { matchesSearch, orig, prop, scaleOf, trendParts } from "../selectors";
import { MovementIndicator } from "./MovementIndicator";
import { CalibrateLayoutToggle } from "./CalibrateLayoutToggle";

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return expanded ? (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6.6 2.4H2.4v4.2M2.4 2.4 6.8 6.8M9.4 13.6h4.2V9.4M13.6 13.6 9.2 9.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M9.4 2.4h4.2v4.2M13.6 2.4 9.2 6.8M6.6 13.6H2.4V9.4M2.4 13.6 6.8 9.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MatrixView() {
  const {
    boardArrangement="recent",simplePills = false, hiddenCategories = [], scoped:rawScoped, search, selectedId, select, dropTarget, setDropTarget, dragId,
    showDefTip, showPersonTip, hideTip, setRating, setEligibility, matrixExpand, setMatrixExpand,
  } = useApp();
  const scoped=arrangeEmployees(rawScoped,boardArrangement);
  const eligible = scoped.filter(e => !e.review_excluded);
  const total = eligible.filter(e => prop(e) != null).length || 1;
  const listH = Math.max(320, window.innerHeight - 280);
  const rowsFit = Math.max(4, Math.floor(listH / 72));
  const anyExpand = !!matrixExpand;

  const columns = [
    ...SCALE.map((s) => ({ ...s, key: `c${s.v}`, rating: s.v as number | null })),
    ...[...new Set(scoped.map(prop).filter((v): v is number => v != null && !Number.isInteger(v)))].sort((a, b) => a - b).map(v => ({ ...scaleOf(v), key: `c${v}`, rating: v as number | null, def: "Decimal rating retained from the source extract.", practice: "Choose a calibration category only when you make a moderation decision." })),
    { v: -1, key: "ce", ...EXCLUDED, rating: null as number | null },
    { v: 0, key: "cm", ...MISSING_DATA, rating: null as number | null },
  ].filter(col => !hiddenCategories.includes(col.key === "ce" ? "excluded" : col.rating == null ? "missing" : String(col.rating))).map((col) => {
    const set = scoped.filter(e => col.key === "ce" ? e.review_excluded : !e.review_excluded && prop(e) === col.rating);
    const expanded = anyExpand && matrixExpand === col.key;
    const cardCols = expanded ? Math.max(1, Math.min(4, Math.ceil((set.length || 1) / rowsFit))) : 1;
    const minw = expanded ? 24 + cardCols * 176 + (cardCols - 1) * 8 : 196;
    const hot = dropTarget === col.key;
    return { ...col, set, expanded, minw, hot, pct: col.rating == null ? 0 : Math.round((set.length * 1000) / total) / 10, bar: Math.round((set.length * 100) / total) };
  });

  return (
    <div className="panel" data-simple-view={simplePills}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <CalibrateLayoutToggle />
        <div className="board-arrange-actions" style={{marginLeft:"auto"}}><BoardArrange/><CategoryVisibility /></div>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 11, overflowX: "auto" }}>
        {!columns.length ? <div className="empty">All categories are hidden. Use Categories to show them.</div> : null}
        {columns.map((col) => (
          <div
            key={col.key}
            data-review-category={col.key === "ce" ? "excluded" : col.rating == null ? "missing" : String(col.rating)}
            onDragOver={(e) => { e.preventDefault(); }}
            onDragEnter={() => setDropTarget(col.key)}
            onDragLeave={() => { if (dropTarget === col.key) setDropTarget(null); }}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const id = dragId.current; dragId.current = null; if (id && (col.rating == null || Number.isInteger(col.rating))) col.key === "ce" ? void setEligibility?.(id, true, "Other") : setRating(id, col.rating); setDropTarget(null); }}
            style={{
              flex: col.expanded ? `0 0 ${col.minw}px` : "1 0 196px",
              minWidth: col.minw,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              borderRadius: 24,
              padding: 11,
              gap: 10,
              background: col.hot ? col.soft : "var(--theme-surface-muted)",
              boxShadow: col.hot ? `inset 0 0 0 2px ${col.color}` : col.expanded ? "0 12px 28px -14px rgba(9,13,70,.28)" : "none",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 7, cursor: "help", flex: 1, minWidth: 0 }} onMouseEnter={(e) => showDefTip(e, col.v ? String(col.v) : "—", col.label, col.def, col.practice)} onMouseLeave={hideTip}>
                <span style={{ width: 22, height: 22, flex: "0 0 22px", borderRadius: 8, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 800, color: col.ink || "var(--theme-on-primary)", background: col.color }}>{col.v === -1 ? "Out" : col.v || "—"}</span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "-.01em", lineHeight: 1.25 }}>{col.label}</span>
                  <span className="muted" style={{ fontSize: 10.5, fontWeight: 600 }}>{col.set.length} people{col.rating == null ? "" : ` · ${col.pct}%`}</span>
                </span>
              </div>
              <button type="button" className="expand-btn" title={col.expanded ? "Show less" : "See all people in this rating"} onClick={() => { hideTip(); setMatrixExpand(col.expanded ? null : col.key); }} style={{ background: col.expanded ? "var(--theme-primary)" : "var(--theme-surface)", color: col.expanded ? "var(--theme-on-primary)" : "var(--theme-muted-text)" }}>
                <ExpandIcon expanded={col.expanded} />
              </button>
            </div>
            <div style={{ height: 5, borderRadius: 999, background: "var(--theme-surface)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", borderRadius: 999, background: col.color, width: `${col.bar}%` }} /></div>
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: col.expanded ? "grid" : "flex", gridTemplateColumns: col.expanded ? "repeat(auto-fill,minmax(168px,1fr))" : "none", flexDirection: "column", gap: 8, alignContent: "flex-start" }}>
              {col.set.map((e) => {
                const p = prop(e);
                const sc = scaleOf(p);
                const t = trendParts(e.rating_overall_last_year, p);
                const moderated = p !== orig(e);
                return (
                  <div
                    key={e.employee_id}
                    id={`emp-card-${e.employee_id}`}
                    className="emp-card"
                    data-calibrated={moderated}
                    title={moderated ? "Calibrated rating changed" : undefined}
                    draggable={(e.can_manage_review ?? e.can_calibrate) !== false}
                    onDragStart={(ev) => { dragId.current = e.employee_id; ev.dataTransfer.setData("text/plain", e.employee_id); ev.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => { dragId.current = null; setDropTarget(null); }}
                    onClick={() => select(e.employee_id)}
                    onMouseEnter={(ev) => showPersonTip(e, ev)}
                    onMouseLeave={hideTip}
                    style={{ opacity: matchesSearch(e, search) ? 1 : 0.24, outline: selectedId === e.employee_id ? "2px solid var(--theme-accent)" : "0px solid transparent", outlineOffset: 2 }}
                  >
                    <div className="emp-card-top">
                      <span style={{ width: 22, height: 22, flex: "0 0 22px", borderRadius: 7, display: "grid", placeItems: "center", fontSize: 10, fontWeight: 750, color: sc.color, background: sc.soft }}>{e.initials}</span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: "18px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.employee_name}</span>
                    </div>
                    <div className="emp-card-meta">
                      <span style={{ fontSize: 11, lineHeight: "14px", fontWeight: 750, color: "var(--theme-muted-text)", background: "var(--theme-border)", borderRadius: 6, padding: "2px 5px" }}>{e.position_level.replace("Level ", "L")}</span>
                      <span style={{ fontSize: 11.5, lineHeight: "14px", fontWeight: 600, color: "var(--theme-muted-text)" }}>Prior {e.rating_overall_last_year ?? "—"}</span>
                      <MovementIndicator movement={t} />
                      <span style={{ fontSize: 12, lineHeight: "14px", fontWeight: 750, color: sc.ink, borderRadius: 7, padding: "2px 7px", background: sc.color }}>{p == null ? "—" : p}</span>
                    </div>
                  </div>
                );
              })}
              {col.set.length === 0 ? <div className="empty">Drop here</div> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
