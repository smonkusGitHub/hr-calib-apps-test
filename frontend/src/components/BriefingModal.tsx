import { ChoiceMenu } from "./ChoiceMenu";
import { FilterValues, conditionChoices, activeFilter } from "./FilterValues";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../context";
import {
  buildRows,
  downloadPdf,
  openPrint,
  ratingSteps,
  ratingText,
  scaleOf,
  type BriefingSort,
} from "../briefingReport";
import { SCALE } from "../constants";
import { availableFilters, filterChipLabel, orig, prop, scoped } from "../selectors";
import type { Employee, FilterRow } from "../types";
import { REPORT_SECTIONS, reportEvidence, type ReportSection } from "../reportContent";
import { fetchEmployees } from "../api";
import { downloadCsv } from "../csv";

const PREVIEW_LIMIT = 25;

function blankFilter(): FilterRow {
  return { id: `rf${Date.now()}`, field: "", op: "any", values: [] };
}

const REPORT_DOC_ICON = (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4.2 2.2h5.2L12.8 5.6v7.2c0 .7-.5 1.2-1.2 1.2H4.2c-.7 0-1.2-.5-1.2-1.2V3.4c0-.7.5-1.2 1.2-1.2Z" stroke="currentColor" strokeWidth="1.4" />
    <path d="M9.2 2.2V5.6h3.6M5.4 9.2h5.2M5.4 11.6h3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function BriefingModal() {
  const { reportOpen, setReportOpen, employees, reportSeed, setReportSeed, sessionId, cycleId } = useApp();
  const filterRoot = useRef<HTMLDivElement>(null);
  const FILTER_FIELDS = availableFilters(employees);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draft, setDraft] = useState<FilterRow[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [sections,setSections]=useState<ReportSection[]>([]);
  const [changedOnly, setChangedOnly] = useState(false);
  const [includeSelfRating, setIncludeSelfRating] = useState(false);
  const [sort, setSort] = useState<BriefingSort>("name");
  const [evidence, setEvidence] = useState<Employee[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setEvidence(null); setError("");
    if (!reportOpen) return;
    let alive = true;
    const controller = new AbortController();
    fetchEmployees(sessionId, cycleId, controller.signal).then((rows) => { if (alive) setEvidence(rows); })
      .catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; controller.abort(); };
  }, [reportOpen, sessionId, cycleId, retry]);

  useEffect(() => {
    if (!reportOpen) return;
    setChangedOnly(false);
    setSort("name");
    setDraft(filters.length ? filters.map((f) => ({ ...f, values: [...f.values] })) : [blankFilter()]);
    setPanelOpen(false);
  }, [reportOpen]); // eslint-disable-line react-hooks/exhaustive-deps -- open resets mode/sort, keeps applied filters

  useEffect(() => {
    if (!panelOpen) return;
    const click = (event: PointerEvent) => { if (!filterRoot.current?.contains(event.target as Node)) setPanelOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setPanelOpen(false); } };
    document.addEventListener("pointerdown", click); document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", click); document.removeEventListener("keydown", key, true); };
  }, [panelOpen]);
  const close = () => {
    setReportOpen(false);
    setReportSeed(null);
  };

  const seedChips = reportSeed?.chips ?? [];
  const seedIdSet = reportSeed ? new Set(reportSeed.ids) : null;
  const currentIds = new Set(employees.map((employee) => employee.employee_id));
  const reportEmployees = evidence ? evidence.filter((employee) => currentIds.has(employee.employee_id) && !employee.review_excluded) : [];
  const baseEmployees = seedIdSet
    ? reportEmployees.filter((e) => seedIdSet.has(e.employee_id))
    : reportEmployees;

  const applied = filters.filter(activeFilter);
  const excludedPeople = scoped((evidence || []).filter(e => currentIds.has(e.employee_id) && e.review_excluded && (!seedIdSet || seedIdSet.has(e.employee_id))), applied);
  const used = draft.map((r) => r.field).filter(Boolean);
  const showAdd = FILTER_FIELDS.some((f) => !used.includes(f.key)) && !draft.some((r) => !r.field);
  const people = scoped(baseEmployees, applied).map((e) => ({
    id: e.employee_id,
    name: e.employee_name,
    title: e.position_title,
    department: e.department,
    manager: e.reports_to,
    level: e.position_level,
    ly: e.rating_overall_last_year,
    orig: orig(e),
    ty: prop(e),
    // The complete weighted self average as recorded; the report shows it with its rating-category description.
    self: e.calculated_self_rating ?? e.self_rating_overall ?? null,
    overview: reportEvidence(e,sections),
    rationale: e.rationale || "",
    reviewCycle: e.review_cycle,
    comparisonCycle: e.previous_cycle,
  }));
  const rows = useMemo(() => buildRows(people, { changedOnly, sort }), [people, changedOnly, sort]);
  const preview = rows.slice(0, PREVIEW_LIMIT);
  const changedN = rows.filter((r) => r.changed).length;
  const countNote = !evidence ? "" : rows.length === 0
    ? "Nothing to download with these briefing filters."
    : `${rows.length} ${rows.length === 1 ? "person" : "people"} in this briefing` +
      (changedN ? ` · ${changedN} rating change${changedN === 1 ? "" : "s"}` : "") +
      (rows.length > PREVIEW_LIMIT ? ` · previewing the first ${PREVIEW_LIMIT}` : "");
  const scopeFilters = [
    ...(employees[0]?.review_cycle ? [`Review cycle: ${employees[0].review_cycle}`, `Comparison cycle: ${employees[0].previous_cycle || "Unavailable"}`] : []),
    `${excludedPeople.length} employees excluded from review metrics and briefing`,
    ...seedChips,
    ...applied.map((f) => filterChipLabel(f, employees)),
    ...(changedOnly ? ["Rating changes only"] : []),
  ];
  const meta = {
    includeOverview: sections.length > 0,
    includeSelfRating,
    title: "Performance calibration briefing",
    date: new Date(),
    filters: scopeFilters,
    fileSlug: seedChips[0] || (applied[0] ? filterChipLabel(applied[0], employees) : ""),
  };

  if (!reportOpen) return null;

  function patch(id: string, next: Partial<FilterRow>) {
    setDraft(draft.map((r) => (r.id === id ? { ...r, ...next } : r)));
  }

  return (
    <div className="overlay" style={{ zIndex: 92 }} onClick={close}>
      <div className="modal" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ marginRight: "auto", minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 750 }}>Calibration briefing</h2>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, maxWidth: "62ch" }}>
              {seedChips.length
                ? "People from the Dashboard list. Optional filters below narrow this briefing only — the chart is unchanged."
                : "Briefing filters narrow the people returned for your authorised view. Session exclusions also apply."}
            </p>
          </div>
          <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={close}>✕</button>
        </div>

        {!evidence ? error ? <p role="alert">{error} <button className="ghost" onClick={() => setRetry((value) => value + 1)}>Retry report</button></p> : <p role="status">Loading report evidence…</p> : null}

        {evidence ? <details><summary>{excludedPeople.length} employees excluded from this review</summary><p>Excluded employees are omitted from review metrics and the rating briefing.</p><ul>{excludedPeople.map(e => <li key={e.employee_id}>{e.employee_name} ({e.employee_id}) — {e.exclusion_reason}</li>)}</ul><button className="ghost" disabled={!excludedPeople.length} onClick={() => {
          downloadCsv("review-excluded-employees.csv", [["Employee ID", "Name", "Review", "Reason"], ...excludedPeople.map(e => [e.employee_id, e.employee_name, e.review_cycle || "", e.exclusion_reason || ""])]);
        }}>Download excluded list</button></details> : null}
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
          {seedChips.map((chip) => (
            <span
              key={chip}
              className="chip"
              title="From the Dashboard chart list"
              style={{
                borderColor: "var(--theme-accent)", background: "#EAF0FB", color: "var(--theme-text)",
                padding: "8px 13px", fontSize: 12, cursor: "default",
              }}
            >
              {chip}
            </span>
          ))}
          <div ref={filterRoot} style={{ position: "relative" }}>
            <button
              type="button"
              className="chip"
              onClick={() => {
                if (panelOpen) setPanelOpen(false);
                else {
                  setDraft(applied.length ? applied.map((f) => ({ ...f, values: [...f.values] })) : [blankFilter()]);
                  setPanelOpen(true);
                }
              }}
              style={{ borderColor: panelOpen || applied.length ? "var(--theme-accent)" : "var(--theme-border)", background: applied.length ? "#EAF0FB" : "var(--theme-surface-muted)", padding: "8px 13px", fontSize: 12 }}
            >
              Filters
              {applied.length ? <span style={{ width: 16, height: 16, borderRadius: 999, background: "var(--theme-accent)", color: "var(--theme-on-primary)", fontSize: 9.5, fontWeight: 800, display: "grid", placeItems: "center" }}>{applied.length}</span> : null}
              <span style={{ fontSize: 9, color: "var(--theme-muted-text)" }}>▼</span>
            </button>
            {panelOpen ? (
              <div style={{ position: "absolute", top: "100%", left: 0, marginTop: 8, zIndex: 70, width: 360, maxHeight: "min(52vh,420px)", overflowY: "auto", background: "var(--theme-surface)", borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 10, boxShadow: "0 2px 6px rgba(9,13,70,.08),0 20px 44px -12px rgba(9,13,70,.36)" }}>
                <button className="icon-btn" aria-label="Close briefing filters" onClick={() => setPanelOpen(false)}>×</button>
                <span className="muted" style={{ fontSize: 10, fontWeight: 550 }}>
                  {seedChips.length
                    ? "Optional filters narrow the Dashboard list further. They apply only to this briefing."
                    : "Same Filters control as Calibrate. These apply only to this briefing — Calibrate stays as it is. Rows combine with AND."}
                </span>
                {draft.map((row, i) => {
                  const spec = FILTER_FIELDS.find((f) => f.key === row.field);
                  const fieldOptions = FILTER_FIELDS.filter((f) => f.key === row.field || !used.includes(f.key));
                  return (
                    <div key={row.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {i > 0 ? <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: ".08em", color: "var(--theme-muted-text)" }}>AND</span> : null}
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <ChoiceMenu label="Filter field" value={row.field} options={fieldOptions.map(f => ({value:f.key,label:f.label}))} onChange={field => patch(row.id, {field, op:"any", values:[]})} placeholder="Choose a field" searchable />
                        {row.field ? <ChoiceMenu label="Filter condition" value={row.op} options={conditionChoices(row.field)} onChange={op => patch(row.id, {op:op as FilterRow["op"]})} /> : null}
                        <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setDraft(draft.filter((r) => r.id !== row.id))}>✕</button>
                      </div>
                      {spec ? <FilterValues key={`${row.id}:${row.field}:${row.op}`} spec={spec} row={row} onChange={values => patch(row.id, { values })} /> : null}
                    </div>
                  );
                })}
                <div style={{ display: "flex", alignItems: "center", gap: 8, borderTop: "1px solid var(--theme-border)", paddingTop: 12 }}>
                  {showAdd ? <button type="button" className="ghost" style={{ fontSize: 12 }} onClick={() => setDraft([...draft, blankFilter()])}>+ Add filter</button> : null}
                  <button type="button" className="primary" style={{ marginLeft: "auto", fontSize: 12 }} onClick={() => { setFilters(draft.filter(activeFilter).map((f) => ({ ...f, values: [...f.values] }))); setPanelOpen(false); }}>Apply</button>
                </div>
              </div>
            ) : null}
          </div>
          {applied.length ? (
            <>
              {applied.map((f) => (
                <button key={f.id} type="button" className="chip" onClick={() => { const next = filters.filter((x) => x.id !== f.id); setFilters(next); setDraft(next.map((x) => ({ ...x, values: [...x.values] }))); }}>
                  {filterChipLabel(f, employees)}
                  <span style={{ width: 15, height: 15, borderRadius: 999, background: "var(--theme-border)", fontSize: 9, fontWeight: 800, display: "grid", placeItems: "center" }}>✕</span>
                </button>
              ))}
              <button type="button" className="ghost" style={{ fontSize: 11 }} onClick={() => { setFilters([]); setDraft([]); setPanelOpen(false); }}>Clear all</button>
            </>
          ) : null}
        </div>

        <section className="report-content-options" aria-label="Report content">
          <div className="report-content-heading"><strong>Report content</strong></div>
          <p>Scores and calibration rationale are always included. Add the overall self rating or any PDP sections below.</p>
          <label className="report-self-option"><input type="checkbox" aria-label="Include overall self rating" checked={includeSelfRating} onChange={e=>setIncludeSelfRating(e.target.checked)}/>Overall self rating</label>
          <div className="report-section-options">{REPORT_SECTIONS.map(([key,label])=><label key={key}><input type="checkbox" checked={sections.includes(key)} onChange={e=>setSections(old=>e.target.checked?[...old,key]:old.filter(k=>k!==key))}/>{label}</label>)}</div>
        </section>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", background: "var(--theme-surface-muted)", borderRadius: 999, padding: 4 }}>
            {(["All people", "Changes only"] as const).map((label) => {
              const on = label === "Changes only" ? changedOnly : !changedOnly;
              return (
                <button key={label} type="button" onClick={() => setChangedOnly(label === "Changes only")} style={{ border: 0, cursor: "pointer", borderRadius: 999, padding: "7px 12px", fontSize: 12, fontWeight: 650, background: on ? "var(--theme-surface)" : "transparent", color: on ? "var(--theme-primary)" : "var(--theme-muted-text)", boxShadow: on ? "0 1px 2px rgba(9,13,70,.08)" : "none" }}>{label}</button>
              );
            })}
          </div>
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as BriefingSort)} style={{ marginLeft: "auto" }}>
            <option value="name">Sort by name</option>
            <option value="title">Sort by position</option>
            <option value="department">Sort by department</option>
            <option value="manager">Sort by manager</option>
            <option value="level">Sort by pay level</option>
            <option value="ty">Sort by TY rating</option>
            <option value="ly">Sort by LY rating</option>
          </select>
        </div>

        {!evidence ? null : preview.length ? (
          <div style={{ overflow: "auto", border: "1.4px solid var(--theme-border)", borderRadius: 18, minHeight: 180, maxHeight: "42vh" }}>
            {preview.map((r) => (
              <article key={r.id} style={{ padding: "14px 16px", borderBottom: "1px solid var(--theme-surface-muted)", background: r.changed ? "var(--theme-change-background)" : "var(--theme-surface)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 750 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 12, fontWeight: 550, marginTop: 2 }}>{r.title}</div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "flex-end", maxWidth: 420 }}>
                    {ratingSteps(r).map((step, i) => {
                      const s = scaleOf(step.value);
                      const text = step.value == null ? "No rating" : ratingText(step.value);
                      const soft = step.value == null ? "#F1F3F5" : (SCALE[step.value - 1]?.soft || "#F1F3F5");
                      return (
                        <span key={`${r.id}-${step.label}`} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                          {i ? <span style={{ color: "#B0B6BE", fontSize: 14, fontWeight: 600, paddingTop: 12 }} aria-hidden="true">→</span> : null}
                          <span style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 9.5, fontWeight: 750, color: "var(--theme-muted-text)", letterSpacing: ".04em", textTransform: "uppercase" }}>{step.label}</span>
                            {step.final ? (
                              <span style={{
                                display: "inline-flex", alignItems: "center", borderRadius: 10, padding: "5px 10px",
                                fontSize: 12.5, fontWeight: 750, color: "var(--theme-text)", background: soft,
                                borderLeft: `3px solid ${step.value == null ? "var(--theme-muted-text)" : s.color}`,
                              }}>{text}</span>
                            ) : (
                              <span style={{ fontSize: 12.5, fontWeight: 650, color: "#3A4046", whiteSpace: "nowrap" }}>{text}</span>
                            )}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
                {sections.length ? <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--theme-border)" }}>
                  <div style={{ fontSize: 9.5, fontWeight: 750, color: "var(--theme-muted-text)", letterSpacing: ".04em" }}>SELECTED PDP DETAILS</div>
                  <div style={{ marginTop: 4, fontSize: 13, fontWeight: 500, lineHeight: 1.55, color: r.overviewMissing ? "var(--theme-muted-text)" : "#3A4046", whiteSpace: "pre-wrap" }}>{r.overview}</div>
                </div> : null}
                {r.changed ? (
                  <div style={{ marginTop: 10, background: "var(--theme-surface-muted)", borderRadius: 12, padding: "10px 12px" }}>
                    <div style={{ fontSize: 9.5, fontWeight: 750, color: "var(--theme-muted-text)", letterSpacing: ".04em" }}>CHANGE RATIONALE</div>
                    <div style={{ marginTop: 4, fontSize: 13, fontWeight: 500, lineHeight: 1.55, color: r.rationaleMissing ? "var(--theme-muted-text)" : "#3A4046", whiteSpace: "pre-wrap" }}>{r.rationale}</div>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: 22, fontSize: 11.5 }}>No people match these briefing filters. Clear a filter or switch back to all people.</div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="muted" style={{ fontSize: 11.5, fontWeight: 550, marginRight: "auto" }}>{countNote}</span>
          <button type="button" className="chip" disabled={!evidence || Boolean(error)} style={{ padding: "9px 15px", fontSize: 12, fontWeight: 700 }} onClick={() => openPrint(meta, rows)}>Print view</button>
          <button type="button" className="primary" disabled={!evidence || Boolean(error)} style={{ fontSize: 12 }} onClick={() => { const result = downloadPdf(meta, rows); if (!result.ok) openPrint(meta, rows); }}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M8 1.6v8.4M8 10 5.4 7.4M8 10l2.6-2.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M2 11.4v1.6a1.6 1.6 0 0 0 1.6 1.6h8.8a1.6 1.6 0 0 0 1.6-1.6v-1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            Download PDF
          </button>
        </div>
      </div>
    </div>
  );
}

export function ReportButton({ compact }: { compact?: boolean }) {
  const { setReportOpen, setReportSeed, setFilterPanelOpen } = useApp();
  return (
    <button
      type="button"
      className="chip"
      title="Download a printable PDF briefing of the people in view"
      onClick={() => { setFilterPanelOpen(false); setReportSeed(null); setReportOpen(true); }}
      style={{ marginLeft: compact ? "auto" : undefined, padding: compact ? "8px 14px" : "9px 15px", fontSize: compact ? 12 : 12.5, fontWeight: compact ? 700 : 650, background: "var(--theme-surface)", color: "var(--theme-text)" }}
    >
      {REPORT_DOC_ICON}
      Download report
    </button>
  );
}

/** Compact report control for Dashboard list surfaces. */
export function ListReportButton({
  people,
  chip,
  disabled,
}: {
  people: Employee[];
  chip: string;
  disabled?: boolean;
}) {
  const { setReportOpen, setReportSeed, setFilterPanelOpen } = useApp();
  const empty = disabled || people.length === 0;
  return (
    <button
      type="button"
      className="icon-btn"
      disabled={empty}
      title={empty ? "No people in this list to export" : `Download report for ${chip}`}
      aria-label={empty ? "Download report unavailable" : `Download report for ${chip}`}
      onClick={() => {
        if (empty) return;
        setFilterPanelOpen(false);
        setReportSeed({
          ids: people.map((e) => e.employee_id),
          chips: [chip],
        });
        setReportOpen(true);
      }}
      style={{
        width: 28, height: 28, flex: "0 0 auto",
        opacity: empty ? 0.4 : 1, cursor: empty ? "not-allowed" : "pointer",
      }}
    >
      {REPORT_DOC_ICON}
    </button>
  );
}
