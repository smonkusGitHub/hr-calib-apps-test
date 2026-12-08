import {useTheme} from "./theme";
import {BOARD_ARRANGEMENTS,type BoardArrangement} from "./boardArrangement";
import { readHiddenCategories, storeHiddenCategories } from "./components/CategoryVisibility";
import { activeFilter } from "./components/FilterValues";
import { useDefinitions } from "./content";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { isWorkView, readAboutAck, writeAboutAck } from "./aboutAck";
import { fetchComparisonGroups, fetchEmployee, fetchEmployeeSummaries, saveEligibility, patchCalibration, revertCalibration } from "./api";
import { AboutView } from "./components/AboutView";
import { ComparisonView } from "./components/ComparisonView";
import { CurveView, readPref } from "./components/CurveView";
import { DashboardView } from "./components/DashboardView";
import { Drawer } from "./components/Drawer";
import { Header } from "./components/Header";
import { HomeView } from "./components/HomeView";
import { MatrixView } from "./components/MatrixView";
import { BriefingModal } from "./components/BriefingModal";
import { ChangesModal, DefinitionsModal, Tooltips } from "./components/Modals";
import { Toolbar } from "./components/Toolbar";
import { Ctx, type OverlayState, type ReportSeed, type TipState } from "./context";
import { filterChipLabel, matchesSearch, orig, prop, scaleOf, scoped as scopeRows, trendParts } from "./selectors";
import { isDescendantOf, parentIndex, type ComparisonGroups } from "./hierarchy";
import type { DashTab, Dim, Employee, FilterRow, GroupField, MovementKey, View } from "./types";

function replaceEmployee(list: Employee[], next: Employee, promote = false): Employee[] {
  if (promote) return [next, ...list.filter(e => e.employee_id !== next.employee_id)];
  return list.map((e) => (e.employee_id === next.employee_id ? next : e));
}

export default function App({ sessionId = null, cycleId = null, targetDistribution = null, targetCycleName = null, account, workspaceTools, panel, emptyState, configureOpen = false, onConfigure, onNavigate, initialView = "home", canEditContent = false, workspaceOpen, onWorkspaceSettings, viewerEmployeeId = null, perspectiveRootId = null, rootChoices = [], viewName = null, calibrationLocked = false }: {
  canEditContent?: boolean;
  sessionId?: string | null; cycleId?: string | null; account?: ReactNode; workspaceTools?: ReactNode;
  panel?: ReactNode; emptyState?: ReactNode; configureOpen?: boolean; onConfigure?: () => void; onNavigate?: (next: View) => void; initialView?: View;
  workspaceOpen?: boolean; onWorkspaceSettings?: () => void;
  targetDistribution?: number[] | null; targetCycleName?: string | null;
  /** Signed-in person's employee ID (null for an administrator without an employee mapping). */
  viewerEmployeeId?: string | null;
  /** Proxy perspective chosen in View settings: show only this authorised manager's descendant team. */
  perspectiveRootId?: string | null;
  rootChoices?: { v: string; l: string }[];
  /** Saved view name, shown as report context in PDFs. */
  viewName?: string | null;
  /** The signed-in account's calibration is locked by an administrator (the server refuses every change). */
  calibrationLocked?: boolean;
}) {
  useDefinitions();
  useTheme();
  const [boardArrangement,updateBoardArrangement]=useState<BoardArrangement>(()=>{try{const saved=localStorage.getItem('cpaCalibration.boardArrangement');return BOARD_ARRANGEMENTS.find(option=>option.value===saved)?.value||'recent'}catch{return 'recent'}});
  const setBoardArrangement=(value:BoardArrangement)=>{updateBoardArrangement(value);try{localStorage.setItem('cpaCalibration.boardArrangement',value)}catch{/* Preference is optional. */}};
  const [simplePills,updateSimplePills]=useState(()=>{try{return localStorage.getItem("cpaCalibration.simplePills")==="true"}catch{return false}});
  const setSimplePills=(simple:boolean)=>{updateSimplePills(simple);try{localStorage.setItem("cpaCalibration.simplePills",String(simple))}catch{/* Preference is optional. */}};
  const [rationaleReason, setRationaleReason] = useState("");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setViewRaw] = useState<View>(() => isWorkView(initialView) && !readAboutAck() ? "about" : initialView);
  const [aboutAcknowledged, setAboutAcknowledged] = useState(() => readAboutAck());
  const [aboutGateNotice, setAboutGateNotice] = useState(false);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<GroupField>("reports_to");
  // Comparison and Dashboard group from the effective View settings and proxy scopes, never a separate manager choice.
  const hierarchyRoot = perspectiveRootId || viewerEmployeeId || rootChoices[0]?.v || null;
  const [comparisonGroups, setComparisonGroups] = useState<ComparisonGroups | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerW, setDrawerW] = useState<number | null>(null);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [filterDraft, setFilterDraft] = useState<FilterRow[]>([]);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [dashTab, setDashTab] = useState<DashTab>("overview");
  const [dashMoveKey, setDashMoveKey] = useState<MovementKey | null>(null);
  const [dashHighRating, setDashHighRating] = useState<number | null>(null);
  const [dashLowRating, setDashLowRating] = useState<number | null>(null);
  const [dashSharePct, setDashSharePct] = useState(true);
  const [hiddenCategories, setHiddenCategoriesState] = useState(readHiddenCategories);
  const [matrixExpand, setMatrixExpand] = useState<string | null>(null);
  const [cell, setCell] = useState<string | null>(null);
  const [d1, setD1] = useState<Dim>("Function");
  const [d3, setD3] = useState<Dim>("Department");
  const [ov, setOv] = useState<OverlayState>({
    leader: readPref("cpaCalibration.showLeaderCurve", false),
    self: readPref("cpaCalibration.showSelfCurve", false),
    calibrated: readPref("cpaCalibration.showCalibratedCurve"),
    target: true,
    org: readPref("cpaCalibration.showOriginalCurve"),
    ly: readPref("cpaCalibration.showLastYearOnCurve"),
  });
  const [curveBreakField, setCurveBreakField] = useState("department");
  const [curveBreakOn, setCurveBreakOn] = useState<Record<string, boolean>>({});
  const [defsOpen, setDefsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSeed, setReportSeed] = useState<ReportSeed | null>(null);
  const [changesOpen, setChangesOpen] = useState(false);
  const [ratingMenu, setRatingMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({ values: true });
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const dragId = useRef<string | null>(null);
  const lastSearch = useRef<string | null>(null);
  const writes = useRef(new Set<string>());
  const writeVersion = useRef(0);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRetry, setDetailRetry] = useState(0);
  const panelOpen = Boolean(panel);
  // A proxy perspective only narrows the authorised list; the server still enforces every read and write.
  const inPerspective = useCallback((rows: Employee[]) => { if (!perspectiveRootId) return rows; const index = parentIndex(rows); return rows.filter((e) => isDescendantOf(e, perspectiveRootId, index)); }, [perspectiveRootId]);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true); setError(null); setEmployees([]); setComparisonGroups(null);
    if (panelOpen) { setLoading(false); setSelectedId(null); setDrawerOpen(false); return; }
    // Grouping is a view aid: if it cannot load, columns fall back to the client-side hierarchy.
    fetchComparisonGroups(sessionId, perspectiveRootId, controller.signal)
      .then((grouping) => { if (alive) setComparisonGroups(grouping); })
      .catch(() => { if (alive) setComparisonGroups(null); });
    fetchEmployeeSummaries(sessionId, cycleId, controller.signal)
      .then((rows) => { if (alive) setEmployees(inPerspective(rows)); })
      .catch((err: Error) => { if (alive) setError(err.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [sessionId, cycleId, panelOpen, perspectiveRootId]);

  const scoped = useMemo(() => scopeRows(employees, filters), [employees, filters]);
  // Context printed on every PDF report: review year, saved view or proxy perspective, and applied filters.
  const reportScope = useMemo(() => {
    const proxy = perspectiveRootId ? rootChoices.find((c) => c.v === perspectiveRootId)?.l : null;
    const view = [viewName, proxy ? `${proxy}'s team` : perspectiveRootId ? "Proxy team" : null].filter(Boolean).join(" · ") || null;
    return { reviewYear: employees.find((e) => e.review_cycle)?.review_cycle ?? null, view,
      filters: filters.filter(activeFilter).map((f) => filterChipLabel(f, employees)) };
  }, [employees, filters, viewName, perspectiveRootId, rootChoices]);
  const selected = employees.find((e) => e.employee_id === selectedId) || null;
  const first = scoped[0];
  useEffect(() => {
    if(first?.employee_id !== selectedId)return;
    const card=document.getElementById(`emp-card-${selectedId}`);
    if(card?.parentElement)card.parentElement.scrollTop=0;
  },[selectedId,first?.employee_id,first?.rating_overall_calibrated,first?.review_excluded]);


  useEffect(() => {
    setDetailError(null);
    if (!drawerOpen || !selectedId || selected?.evidence_loaded !== false || writes.current.has(selectedId)) return;
    let alive = true;
    const controller = new AbortController();
    const version = writeVersion.current;
    fetchEmployee(selectedId, sessionId, cycleId, controller.signal).then((employee) => {
      if (alive && version === writeVersion.current && !writes.current.has(employee.employee_id)) {
        setEmployees((rows) => replaceEmployee(rows, employee));
      }
    }).catch((e: Error) => { if (alive) setDetailError(e.message); });
    return () => { alive = false; controller.abort(); };
  }, [drawerOpen, selectedId, selected?.evidence_loaded, sessionId, cycleId, detailRetry]);

  function beginWrite(id: string) { writes.current.add(id); writeVersion.current++; }
  function endWrite(id: string) { writes.current.delete(id); setDetailRetry((value) => value + 1); }

  useEffect(() => {
    if (view !== "matrix") { lastSearch.current = null; return; }
    const q = search.trim();
    if (!q || q === lastSearch.current) return;
    lastSearch.current = q;
    const hit = scoped.find((e) => matchesSearch(e, q));
    if (!hit) return;
    const el = document.getElementById(`emp-card-${hit.employee_id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    el.classList.add("search-hit");
    const t = window.setTimeout(() => el.classList.remove("search-hit"), 2000);
    return () => window.clearTimeout(t);
  }, [search, view, scoped]);

  const tipPos = (ev: MouseEvent, width: number) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const x = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    let y = r.bottom + 8;
    if (y + 140 > window.innerHeight) y = Math.max(8, r.top - 148);
    return { x, y };
  };

  const showDefTip = (ev: MouseEvent, badge: string, label: string, def: string, practice: string) => {
    setTip({ kind: "def", badge, label, def, practice, ...tipPos(ev, 300) });
  };
  const showPersonTip = (e: Employee, ev: MouseEvent) => {
    if (dragId.current) return;
    const p = prop(e);
    const sc = scaleOf(p);
    const t = trendParts(e.rating_overall_last_year, p);
    setTip({
      kind: "person", badge: e.initials, label: e.employee_name, role: e.position_title,
      level: e.position_level, manager: e.reports_to, ly: e.rating_overall_last_year == null ? "Unavailable" : String(e.rating_overall_last_year),
      cy: p == null ? "—" : String(p), movement: t, color: sc.color, ink: sc.ink,
      ...tipPos(ev, 260),
    });
  };

  const setView = useCallback((next: View) => {
    if (isWorkView(next) && !aboutAcknowledged) {
      setAboutGateNotice(true);
      setViewRaw("about");
      return;
    }
    if (next === "about" || next === "home") {
      /* keep notice only when redirected from a locked module */
    } else {
      setAboutGateNotice(false);
    }
    setViewRaw(next);
  }, [aboutAcknowledged]);

  const acknowledgeAbout = useCallback((nextView: View = "matrix") => {
    writeAboutAck();
    setAboutAcknowledged(true);
    setAboutGateNotice(false);
    setViewRaw(isWorkView(nextView) || nextView === "home" || nextView === "about" ? nextView : "matrix");
    onNavigate?.(nextView);
  }, [onNavigate]);

  const clearAboutGateNotice = useCallback(() => setAboutGateNotice(false), []);

  const select = (id: string | null) => {
    setSelectedId(id);
    setEditing(false);
    setRatingMenu(false);
    const emp = employees.find((e) => e.employee_id === id);
    setDraft(emp?.rationale || "");
    setRationaleReason(emp?.rationale_reason || "");
  };

  const setRating = useCallback(async (id: string, val: number | null) => {
    const current = employees.find((e) => e.employee_id === id);
    if (!current || writes.current.has(id)) return;
    if (current.can_calibrate === false) {
      if (current.review_excluded && val === null && current.can_manage_review) {
        beginWrite(id);
        try { const saved = await saveEligibility(id, false, "New hire", sessionId, cycleId); setEmployees(list => replaceEmployee(list, saved)); }
        catch (err) { setError((err as Error).message); }
        finally { endWrite(id); setDropTarget(null); }
      } else setError("A writable assessment is needed to assign a rating. You can restore an unrated employee to Missing data.");
      return;
    }
    if (prop(current) === val && !current.review_excluded) { setSelectedId(id); setDropTarget(null); return; }
    const optimistic: Employee = { ...current, rating_overall_calibrated: val, review_excluded: false, exclusion_reason: "", exclusion_automatic: false };
    setEmployees((list) => replaceEmployee(list, optimistic, true));
    setSelectedId(id);
    setDropTarget(null);
    setEditing(val !== orig(current));
    setDraft(current.rationale || "");
    setRationaleReason(current.rationale_reason || "");
    beginWrite(id);
    try {
      const saved = await patchCalibration(id, { calibrated_rating: val, ...(current.review_excluded ? { include_in_review: true } : {}) }, sessionId, cycleId);
      setEmployees((list) => replaceEmployee(list, saved));
    } catch (err) {
      setError((err as Error).message);
      const rows = await fetchEmployeeSummaries(sessionId, cycleId);
      setEmployees(inPerspective(rows));
    } finally { endWrite(id); }
  }, [employees, sessionId, cycleId]);

  const saveRationale = async () => {
    if (!selectedId) return;
    setError(null);
    beginWrite(selectedId);
    try {
      const saved = await patchCalibration(selectedId, { rationale: draft, ...(cycleId ? { rationale_reason: rationaleReason } : {}) }, sessionId, cycleId);
      setEmployees((list) => replaceEmployee(list, saved));
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally { endWrite(selectedId); }
  };

  const revert = async (id: string) => {
    beginWrite(id);
    try {
      const saved = await revertCalibration(id, sessionId, cycleId);
      setEmployees((list) => replaceEmployee(list, saved));
      setEditing(false);
      setDraft("");
    } catch (err) {
      setError((err as Error).message);
    } finally { endWrite(id); }
  };

  const setEligibility = async (id: string, excluded: boolean, reason?: string) => {
    const current = employees.find(e => e.employee_id === id);
    if (!current || writes.current.has(id)) return;
    if ((current.can_manage_review ?? current.can_calibrate) === false) { setError("This review is locked or you do not have permission to change review eligibility."); return; }
    setSelectedId(id); setDrawerOpen(true);
    beginWrite(id);
    try { const saved = await saveEligibility(id, excluded, reason || employees.find(e => e.employee_id === id)?.exclusion_reason || "New hire", sessionId, cycleId); setEmployees(rows => replaceEmployee(rows, saved, true)); }
    catch (err) { setError((err as Error).message); }
    finally { endWrite(id); setDropTarget(null); }
  };

  const value = {
    boardArrangement,setBoardArrangement,simplePills,setSimplePills, setEligibility, rationaleReason, setRationaleReason,
    employees, sessionId, cycleId, targetDistribution, targetCycleName, view, setView, aboutAcknowledged, acknowledgeAbout, aboutGateNotice, clearAboutGateNotice,
    detailError, retryDetails: () => setDetailRetry((value) => value + 1),
    search, setSearch, group, setGroup, hierarchyRoot, comparisonGroups, selectedId, select,
    drawerOpen, setDrawerOpen, drawerW, setDrawerW, filters, filterDraft, setFilterDraft, filterPanelOpen, setFilterPanelOpen,
    applyFilters: () => {
      const applied = filterDraft.filter(activeFilter).map((f) => ({ ...f, values: [...f.values] }));
      setFilters(applied); setFilterDraft(applied); setFilterPanelOpen(false); setCell(null);
    },
    clearFilters: () => { setFilters([]); setFilterDraft([]); setCell(null); },
    removeFilter: (id: string) => {
      const next = filters.filter((f) => f.id !== id);
      setFilters(next); setFilterDraft(next.map((f) => ({ ...f, values: [...f.values] }))); setCell(null);
    },
    reportScope,
    dashTab, setDashTab, dashMoveKey, setDashMoveKey, dashHighRating, setDashHighRating,
    dashLowRating, setDashLowRating, dashSharePct, setDashSharePct, matrixExpand, setMatrixExpand,
    hiddenCategories, setHiddenCategories: (categories: string[]) => { setHiddenCategoriesState(categories); storeHiddenCategories(categories); setMatrixExpand(null); setCell(null); },
    cell, setCell, d1, setD1, d3, setD3, ov, setOv,
    curveBreakField, setCurveBreakField, curveBreakOn, setCurveBreakOn,
    defsOpen, setDefsOpen, reportOpen, setReportOpen, reportSeed, setReportSeed, changesOpen, setChangesOpen,
    ratingMenu, setRatingMenu, editing, setEditing, draft, setDraft, openSections, setOpenSections,
    dropTarget, setDropTarget, dragId, tip, showDefTip, showPersonTip, hideTip: () => setTip(null),
    setRating, saveRationale, revert, scoped, selected,
  };

  const landing = Boolean(panel) || view === "home" || view === "about";

  return (
    <Ctx.Provider value={value}>
      <div className={`shell${landing ? " shell-landing" : ""}`}>
        <Header account={account} configureOpen={configureOpen} onConfigure={onConfigure} onNavigate={onNavigate} panelOpen={Boolean(panel)} workspaceOpen={workspaceOpen} onWorkspaceSettings={onWorkspaceSettings} />
        <main style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          {!panel ? workspaceTools : null}
          {error && employees.length > 0 ? <p role="alert">{error}<button className="ghost" onClick={() => setError(null)}>Dismiss</button></p> : null}
          {panel || (landing ? (
            view === "home" ? <HomeView /> : <AboutView canEdit={canEditContent} />
          ) : loading ? <section className="card calibration-empty" role="status"><h2>Loading your authorised employees…</h2></section>
            : error && employees.length === 0 ? <section className="card calibration-empty" role="alert"><h2>Unable to load your team</h2><p>{error}</p><p>Choose another view or change account using the top menu.</p></section>
            : employees.length === 0 ? emptyState || <section className="card calibration-empty"><h2>No employees available in this view</h2><p>Check your selected team and review cycle.</p></section>
            : (
            <>
              {calibrationLocked ? <p role="status" className="form-notice error calibration-locked-notice">Your calibration access is locked by an administrator. You can still view, filter and export, but you can't change ratings, rationale, reasons or review eligibility.</p> : null}
              <Toolbar />
              {view === "curve" ? <CurveView /> : (
                <div className="workspace-row">
                  {view === "matrix" ? <MatrixView /> : null}
                  {view === "compare" ? <ComparisonView /> : null}
                  {view === "dashboard" ? <DashboardView /> : null}
                  <Drawer />
                </div>
              )}
            </>
          ))}
        </main>
        {!panel ? <><Tooltips /><ChangesModal /><BriefingModal /><DefinitionsModal canEdit={canEditContent} /></> : null}
      </div>
    </Ctx.Provider>
  );
}
