import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { TargetCurveSettings } from "./TargetCurveSettings";
import { RevisedExtractUpload } from "./RevisedExtractUpload";

export type ReviewCycle = { id: string; name: string; locked: boolean; previous_cycle_id: string | null; target_distribution?: number[] | null };
export type CycleList = { cycles: ReviewCycle[]; active_cycle_id: string | null; revision: number };
type Batch = {
  id: string; cycle_id: string; status: string; duplicate?: boolean; activated?: boolean; created_at?: string;
  validation: { valid: boolean; counts: Record<string, number>; issues: { severity: string; code: string; count: number }[] };
  population: { incoming: number; new: number; absent_from_workforce: number };
  unmatched_pdp_ids: string[]; excluded_pdp_ids: string[]; review_required?: string[];
};
export type OrganisationPerson = { employee_id: string; name: string; department: string; employee_count: number; reporting_levels: number };
/** GET /api/admin/data/clear-calibrations/preview */
type ClearPreview = { kind: "calibration"; scope: "all_review_years"; token: string; locked_review_years: string[]; kept: Record<string, number>;
  counts: { records_restored: number; ratings_restored: number; rationales_cleared: number; reasons_cleared: number; review_flags_cleared: number; review_years: number } };
/** GET /api/admin/data/reset/preview */
type ResetPreview = { kind: "data"; token: string; records_to_delete: number; deletes: Record<string, number>; kept: Record<string, number> };
type MaintenancePreview = ClearPreview | ResetPreview;
const MAINTENANCE = {
  calibration: { word: "CLEAR", preview: "/admin/data/clear-calibrations/preview", action: "/admin/data/clear-calibrations" },
  data: { word: "RESET", preview: "/admin/data/reset/preview", action: "/admin/data/reset" },
} as const;

type Organisation = { employee_count: number; matched_pdp_count: number; reporting_levels: number; active_cycle_id: string | null; people: OrganisationPerson[] };

export function ExtractLoader({ section = "data", onViewCalibration }: { section?: "data" | "reviews"; onViewCalibration?: (cycleId: string) => void }) {
  const [resetOpen, setResetOpen] = useState<false | "data" | "calibration">(false);
  const [resetText, setResetText] = useState("");
  const [resetPreview, setResetPreview] = useState<MaintenancePreview | null>(null);
  const [uploadKey, setUploadKey] = useState(0);
  const [history, setHistory] = useState<Batch[]>([]);
  const [cycles, setCycles] = useState<ReviewCycle[]>([]);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);

  async function refresh() {
    const [c, b, o] = await Promise.all([apiRequest("/review-cycles"), apiRequest("/imports"), apiRequest("/imports/organisation")]);
    const catalog: CycleList = await c.json();
    setCycles(catalog.cycles); setHistory(await b.json()); setOrganisation(await o.json());
  }
  useEffect(() => { let alive = true; void refresh().catch((e: Error) => { if (alive) setError(e.message); }); return () => { alive = false; }; }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); await refresh(); } catch (e) { setError((e as Error).message); setResetPreview(null); setResetText(""); }
    finally { setBusy(false); }
  }
  async function change(c: ReviewCycle, body: object) {
    await apiRequest(`/review-cycles/${encodeURIComponent(c.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setMessage("Review settings saved.");
  }
  async function openReset(kind: "data" | "calibration") {
    setResetOpen(kind); setResetText(""); setResetPreview(null); setBusy(true); setError(""); setMessage("");
    try { setResetPreview({ ...(await (await apiRequest(MAINTENANCE[kind].preview)).json()), kind }); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function clearData() {
    if (!resetOpen || !resetPreview) return;
    const kind = resetOpen;
    try {
      await apiRequest(MAINTENANCE[kind].action, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: resetText, token: resetPreview.token }) });
    } catch (e) {
      const reason = (e as Error).message;
      // A stale preview: show fresh counts so the administrator reviews them before trying again.
      if (/preview again/i.test(reason)) { await openReset(kind); setError(reason); return; }
      throw e;
    }
    setResetOpen(false); setResetText(""); setResetPreview(null); setEditing(false); setUploadKey(key => key + 1);
    setMessage(kind === "calibration"
      ? "Calibrated data cleared for all review years: ratings restored to the imported source ratings, rationales and reasons cleared. Evidence, exclusions, saved views, access and locks are kept."
      : "Data reset. Accounts, roles, calibration locks, settings and identity mappings are kept. Upload Workforce and PDP extracts to start again; mappings reconnect automatically.");
  }
  const reset = () => { setMessage(""); };
  const loaded = Boolean(organisation?.active_cycle_id);
  const currentName = cycles.find((c) => c.id === organisation?.active_cycle_id)?.name;
  const latest = history.find((b) => b.status === "committed" && b.cycle_id === organisation?.active_cycle_id && b.activated);
  const showForm = !loaded || editing;

  return <div className="extract-loader" aria-label="Extract loader">
    {error ? <p role="alert" className="form-notice error">{error}</p> : null}
    {message ? <p role="status" className="form-notice success">{message}</p> : null}
    {section === "data" ? <>
      <section className={`card loaded-organisation${loaded ? " is-loaded" : ""}`}>
        <div className="loaded-heading"><div><span className="section-kicker">Shared organisation data</span><h2>{loaded ? `${currentName} is ready for calibration` : "Connect your organisation"}</h2>
          <p>{loaded ? "Loaded once. Managers see all their descendants; HR partners see their assigned teams." : "Upload Workforce and PDP together or separately. Workforce defines your shared population."}</p></div>
          {loaded ? <div className="loaded-actions">{onViewCalibration ? <button className="primary" onClick={() => onViewCalibration(organisation!.active_cycle_id!)}>View calibration</button> : null}
            {!editing ? <button className="ghost" onClick={() => { reset(); setEditing(true); }}>Update extracts</button> : null}</div> : null}
        </div>
        {loaded ? <><div className="data-metrics">
          <div><strong>{organisation!.employee_count}</strong><span>Workforce employees</span></div>
          <div><strong>{organisation!.matched_pdp_count}</strong><span>Matched PDP assessments</span></div>
          <div><strong>{organisation!.employee_count - organisation!.matched_pdp_count}</strong><span>Awaiting PDP data</span></div>
          <div><strong>{organisation!.reporting_levels}</strong><span>Reporting levels</span></div>
        </div><p className="data-caption">{latest?.created_at ? `Last loaded ${new Date(latest.created_at).toLocaleString()}. ` : ""}Your own record is excluded from manager and HR views.</p></> : null}
      </section>
      {showForm ? <RevisedExtractUpload key={uploadKey} initialYear={currentName && /^\d{4}$/.test(currentName) ? currentName : "2026"}
        currentYear={currentName && /^\d{4}$/.test(currentName) ? currentName : undefined}
        onLoaded={async () => { await refresh(); setEditing(true); setMessage(""); }}
        onCancel={loaded ? () => { reset(); setEditing(false); } : undefined}
        /> : null}
      <section className="card" style={{ padding: "18px 24px" }} aria-label="Reset application data">
        {!resetOpen ? <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <button className="ghost danger-text" disabled={busy} onClick={() => void openReset("calibration")}>Clear calibrated data</button>
          <button className="ghost danger-text" disabled={busy} onClick={() => void openReset("data")}>Reset data</button>
          <span className="data-caption">Administrators only. Each shows exactly what changes before you confirm.</span>
        </div> : <div role="group" aria-label="Confirm data reset"><strong>{resetOpen === "calibration" ? "Clear calibrated data for all review years?" : "Reset data and start again?"}</strong>
            <p>{resetOpen === "calibration"
              ? "Across every review year, calibrated ratings go back to the imported source ratings, and rationales and calibration reasons are cleared. A reversal is added to history for each record."
              : "Imported Workforce and PDP records, review years, calibration decisions and history, saved views and team access are removed. Sign-in accounts and their settings are kept."}</p>
            {resetPreview ? <div aria-label="Records affected" className="form-notice maintenance-preview">
              {resetPreview.kind === "calibration" ? <>
                <strong>{resetPreview.counts.records_restored.toLocaleString()} calibrated records to restore across {resetPreview.counts.review_years.toLocaleString()} review years</strong>
                <h4>Changes</h4><ul>
                  <li>Ratings restored to source: {resetPreview.counts.ratings_restored.toLocaleString()}</li>
                  <li>Rationales cleared: {resetPreview.counts.rationales_cleared.toLocaleString()}</li>
                  <li>Calibration reasons cleared: {resetPreview.counts.reasons_cleared.toLocaleString()}</li>
                  <li>Post-import review flags cleared: {resetPreview.counts.review_flags_cleared.toLocaleString()}</li>
                </ul>
                {resetPreview.locked_review_years.length ? <p role="alert">Locked review years: {resetPreview.locked_review_years.join(", ")}. Unlock them under Review years before clearing.</p> : null}
              </> : <>
                <strong>{resetPreview.records_to_delete.toLocaleString()} stored records to delete</strong>
                <h4>Deleted</h4><ul>{Object.entries(resetPreview.deletes).map(([label, count]) => <li key={label}>{label}: {count.toLocaleString()}</li>)}</ul>
              </>}
              <h4>Kept</h4><ul>{Object.entries(resetPreview.kept).map(([label, count]) => <li key={label}>{label}: {count.toLocaleString()}</li>)}</ul>
            </div> : <p role="status">{busy ? "Counting records…" : "Counts are unavailable. Cancel and reopen this confirmation to try again."}</p>}
            <label>Type {MAINTENANCE[resetOpen].word} to confirm<input className="clean-input" aria-label={resetOpen === "calibration" ? "Clear confirmation" : "Reset confirmation"} value={resetText} disabled={busy || !resetPreview} onChange={e => setResetText(e.target.value)} /></label>
            <div className="upload-buttons"><button className="ghost danger-text" disabled={busy || !resetPreview || resetText !== MAINTENANCE[resetOpen].word || (resetPreview.kind === "calibration" && resetPreview.locked_review_years.length > 0)} onClick={() => void run(clearData)}>{busy ? "Working…" : resetOpen === "calibration" ? "Confirm clear calibrated data" : "Confirm reset data"}</button>
              <button className="ghost" disabled={busy} onClick={() => { setResetOpen(false); setResetText(""); setResetPreview(null); }}>Keep data</button></div>
          </div>}
      </section>
      <details className="card import-history"><summary>Upload history <span>{history.length} batches</span></summary><table><thead><tr><th>Review</th><th>Employees</th><th>Status</th><th>Uploaded</th></tr></thead><tbody>{history.map((b) => <tr key={b.id}><td>{cycles.find((c) => c.id === b.cycle_id)?.name}</td><td>{b.population.incoming}</td><td>{b.status === "committed" ? "Loaded" : b.status === "validated" ? "Ready" : "Needs review"}{b.activated === false ? " · historical" : ""}</td><td>{b.created_at ? new Date(b.created_at).toLocaleString() : "—"}</td></tr>)}</tbody></table>{!history.length ? <p>No uploads yet.</p> : null}</details>
    </> : <section className="card review-settings"><h2>Review years & comparisons</h2><p>Keep each year’s evidence and calibration decisions together. Add another year from Data, then choose it for comparison here.</p>
      {cycles.map((c) => <div className="review-cycle-settings" key={c.id}><div className="review-cycle-card"><div><strong>{c.name}</strong><span>{c.id === organisation?.active_cycle_id ? "Current review" : "Historical review"}{c.locked ? " · locked" : ""}</span></div>
        <label>Compare with<select className="clean-input" aria-label={`Comparison for ${c.name}`} value={c.previous_cycle_id || ""} disabled={busy} onChange={(e) => void run(() => change(c, { previous_cycle_id: e.target.value || null }))}><option value="">No comparison</option>{cycles.filter((p) => p.id !== c.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <button className="ghost" disabled={busy} onClick={() => void run(() => change(c, { locked: !c.locked }))}>{c.locked ? "Unlock" : "Lock"} {c.name}</button></div>
        <TargetCurveSettings cycle={c} onSaved={refresh} /></div>)}
      {!cycles.length ? <p>Load a review year from Data to get started.</p> : null}<p className="data-caption">Lock a completed review to prevent changes. Missing prior-year ratings stay empty.</p>
    </section>}
  </div>;
}
