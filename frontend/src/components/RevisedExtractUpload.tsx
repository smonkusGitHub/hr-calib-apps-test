import { useState } from "react";
import { apiRequest } from "../api";

type ExtractKind = "workforce" | "current" | "historical";
type Run = { calibration_policy?: "preserve" | "refresh"; id: string; status: string; valid: boolean; duplicate?: boolean; current_year: string; comparison_year: string | null; current_cycle_id?: string; workforce_uploaded?: boolean; pdp_uploaded?: boolean;
  hierarchy_changes?: { employee_id: string; previous_manager_employee_id: string | null; new_manager_employee_id: string | null }[];
  population: { incoming: number; new: number; absent_from_workforce: number };
  years: { year: string; role: string; validation: { counts: Record<string, number>; issues: { code: string; count: number; severity: string }[] };
    provenance: { workforce: { sheet: string | null; ignored_columns?: string[] }; pdp: { sheet: string | null }; source_review_checks?: { employee_id: string; note: string }[]; position_resolutions: { employee_id: string; selected_employee_id: string | null }[] } }[] };

export async function encodedExtract(file: File) {
  if (!/\.(csv|xlsx)$/i.test(file.name) || !file.size || file.size > 25 * 1024 * 1024) throw new Error("Choose an Excel (.xlsx) or CSV file up to 25 MB.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The file could not be read. Please choose it again."));
    reader.readAsDataURL(file);
  });
  return { name: file.name, data_base64: data, sheet: null };
}

function ExtractDropArea({ label, title, hint, file, disabled, onFile, onError }: {
  label: string; title: string; hint: string; file: File | null; disabled: boolean;
  onFile: (file: File | null) => void; onError: (message: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return <div className="extract-drop-area">
    <label className={`upload-file${file ? " has-file" : ""}${dragging ? " is-dragging" : ""}`}
      onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
      onDrop={event => {
        event.preventDefault(); setDragging(false);
        if (disabled) return;
        if (event.dataTransfer.files.length !== 1) { onError("Drop one extract file at a time."); return; }
        onFile(event.dataTransfer.files[0]);
      }}>
      <span className="upload-file-icon" aria-hidden="true">{file ? "✓" : "↑"}</span>
      <strong>{title}</strong><span>{hint}</span>
      <input type="file" accept=".xlsx,.csv" aria-label={label} disabled={disabled}
        onChange={event => { const chosen = event.target.files?.[0]; if (chosen) onFile(chosen); event.target.value = ""; }} />
      <span className="upload-file-name">{file?.name || "Drag and drop Excel or CSV, or choose a file"}</span>
    </label>
    {file ? <button className="text-action" type="button" disabled={disabled} aria-label={`Clear ${label}`} onClick={() => onFile(null)}>Remove file</button> : null}
  </div>;
}

const issueLabels: Record<string, string> = {
  pdp_waiting_for_workforce: "PDP employees awaiting a matching Workforce record; evidence is retained outside team views",
  workforce_employee_without_pdp: "Employees without PDP remain visible with missing ratings",
  position_resolution: "Position relationships use the first listed holder or an outside-extract boundary",
  duplicate_goal_keys_preserved: "Repeated goal keys retained as separate evidence",
  weights_not_one_hundred: "Employees whose supplied weights do not total 100%",
  source_review_checks: "Source rows flagged for review",
  pdp_employee_not_in_workforce: "PDP employees have no Workforce match",
  conflicting_goal_rows: "Conflicting goal evidence needs correction",
  hierarchy_cycle: "Reporting links contain a cycle",
};

export function RevisedExtractUpload({ onLoaded, onCancel, initialYear = "2026", currentYear }: {
  onLoaded: (run: Run) => Promise<void>; onCancel?: () => void; initialYear?: string; currentYear?: string;
}) {
  const [kind, setKind] = useState<ExtractKind>("workforce");
  const [file, setFile] = useState<File | null>(null);
  const [year, setYear] = useState(initialYear);
  const [run, setRun] = useState<Run | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const current = kind === "current" ? year : currentYear || initialYear;
  const comparison = kind === "historical" ? year : "";
  const workforce = kind === "workforce" ? file : null;
  const files = kind !== "workforce" ? [{ year, file }] : [];
  const selectedFiles = files.filter(f => f.file);
  const title = kind === "workforce" ? "Workforce extract" : kind === "current" ? "Current PDP extract" : "Historical PDP extract";
  const hint = kind === "workforce" ? "People, positions and reporting relationships" : kind === "current" ? "The review you will calibrate" : `Previous review for comparison with ${current}`;
  const requirements = !file ? ""
    : kind !== "workforce" && !/^\d{4}$/.test(year) ? "Enter a four-digit review year."
    : kind === "historical" && !currentYear ? "Load current PDP data before adding historical data."
    : kind === "historical" && Number(year) >= Number(current) ? "Historical data must be from an earlier year than current data." : "";
  const ready = !!file && !requirements;
  const warnings = !!run && (run.years.some(y => y.validation.issues.length > 0) || !!run.hierarchy_changes?.length || run.population.new > 0 || run.population.absent_from_workforce > 0);
  function reset() { setRun(null); setAck(false); setError(""); }
  function changeYear(value: string) {
    reset(); setYear(value);
  }
  function changeKind(value: ExtractKind) {
    reset(); setKind(value); setFile(null); setSuccess("");
    changeYear(value === "historical" ? String(Number(currentYear || initialYear) - 1) : currentYear || initialYear);
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function preview() {
    reset();
    if (!ready) throw new Error(requirements);
    if ([...(workforce ? [workforce] : []), ...selectedFiles.map(f => f.file!)].reduce((sum, f) => sum + f.size, 0) > 50 * 1024 * 1024) throw new Error("Keep the combined upload below 50 MB.");
    if (new Set(selectedFiles.map(f => f.year)).size !== selectedFiles.length) throw new Error("Each PDP file needs a different review year.");
    const body = { workforce: workforce ? await encodedExtract(workforce) : null,
      years: await Promise.all(selectedFiles.map(async f => ({ ...await encodedExtract(f.file!), year: f.year, round_overall: false }))),
      current_year: current, comparison_year: comparison || null, preserve_comparison: true, calibration_policy: "preserve" };
    setRun(await (await apiRequest("/import-runs/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json());
  }
  async function load() {
    const result: Run = await (await apiRequest(`/import-runs/${run!.id}/commit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acknowledge_warnings: ack }) })).json();
    await onLoaded(result);
    setSuccess(`${title}${kind === "workforce" ? "" : ` · ${year}`} loaded successfully. Choose the next extract type to continue.`);
    setFile(null); reset();
  }
  return <section className="card upload-workflow revised-upload single-extract-upload" aria-label="Excel and CSV upload">
    <div className="upload-title"><h2>Update shared data</h2><p>Choose an extract type, then upload one file at a time.</p></div>
    {success ? <p role="status" className="form-notice success">{success}</p> : null}
    {error ? <p role="alert" className="form-notice error">{error}{run ? <> <button className="ghost" disabled={busy} onClick={() => void perform(preview)}>Review again</button></> : null}</p> : null}
    <div className="upload-cycle-row">
      <label>Extract type<select className="clean-input" aria-label="Extract type" value={kind} disabled={busy} onChange={e => changeKind(e.target.value as ExtractKind)}>
        <option value="workforce">Workforce extract</option><option value="current">Current PDP data</option><option value="historical">Historical PDP data</option>
      </select></label>
      {kind !== "workforce" ? <label>Review year<input className="clean-input" aria-label="Review year" value={year} maxLength={4} inputMode="numeric" disabled={busy || !!run} onChange={e => changeYear(e.target.value)} /></label> : null}
    </div>
    {!run ? <>
      <ExtractDropArea label="Extract file" title={title} hint={hint} file={file} disabled={busy}
        onFile={chosen => { reset(); setSuccess(""); setFile(chosen); const suggested = kind !== "workforce" ? chosen?.name.match(/(20\d{2})/)?.[1] : undefined; if (suggested) changeYear(suggested); }} onError={setError} />
      {requirements ? <p id="upload-requirements" className="data-caption">{requirements}</p> : null}
      <div className="upload-buttons"><button className="primary" aria-describedby={requirements ? "upload-requirements" : undefined} disabled={busy || !ready} onClick={() => void perform(preview)}>{busy ? "Checking…" : "Review upload"}</button>
        {onCancel ? <button className="ghost" disabled={busy} onClick={onCancel}>Done</button> : null}</div>
    </> : null}
    {run ? <section className="extract-preview" aria-label="Revised extract preview">
      <div className="revised-selection"><div><strong>{workforce?.name || "PDP update · existing Workforce retained"}</strong><span>{selectedFiles.map(f => `${f.year}: ${f.file?.name}`).join(" · ")}</span></div><button className="ghost" disabled={busy} onClick={reset}>Change file</button></div>
      {run.pdp_uploaded !== false ? <p className="data-caption">Calibrated changes and rationales are preserved when uploading data.</p> : null}
      {run.pdp_uploaded !== false ? <p className="data-caption">Goal weights are read automatically: when every weight in the file is between 0 and 1 they are fractions (0.125 = 12.5%); otherwise they are percentages (25 = 25%).</p> : null}
      <div className="preview-heading"><h3>{run.status === "committed" ? "Data loaded" : run.valid ? "Ready to load" : "Review needed"}</h3><span className="status-pill">{run.population.incoming} employees</span></div>
      {run.workforce_uploaded !== false ? <p>{run.status === "committed" ? `This upload added ${run.population.new} employee IDs and retired ${run.population.absent_from_workforce} old employees.` : `${run.population.new} new employee IDs · ${run.population.absent_from_workforce} old employees will become inactive.`} Their history is retained; account and session links may need reassignment.</p> : <p>Workforce membership and reporting lines are retained. PDP records without Workforce matches are stored until Workforce is loaded.</p>}
      {run.pdp_uploaded === false ? <p>Existing PDP evidence and calibration decisions are preserved.</p> : null}
      {run.status === "committed" && run.duplicate ? <p className="data-caption">This upload was loaded previously. This check did not change any data.</p> : null}
      {run.hierarchy_changes?.length ? <details className="validation-details"><summary>{run.hierarchy_changes.length} reporting relationships change access</summary>{run.hierarchy_changes.map(c => <p key={c.employee_id}>{c.employee_id}: {c.previous_manager_employee_id || "outside extract"} → {c.new_manager_employee_id || "outside extract"}</p>)}</details> : null}
      {run.pdp_uploaded !== false ? <><p>Current data: {run.current_year}{run.comparison_year ? ` · Historical comparison: ${run.comparison_year}` : " · No historical comparison loaded"}</p><table><thead><tr><th>Year</th><th>Use</th><th>PDP matched</th><th>Without PDP</th></tr></thead><tbody>{run.years.map(y => <tr key={y.year}><td>{y.year}</td><td>{y.role === "current" ? "Current data · calibration" : "Historical data · comparison"}</td><td>{y.validation.counts.matched_employees}</td><td>{y.validation.counts.workforce_only_employees}</td></tr>)}</tbody></table></> : null}
      {run.years.map(y => <details className="validation-details" key={y.year}><summary>{y.year} · {y.validation.issues.length} checks to review</summary>
        <p className="data-caption">Workforce: {run.workforce_uploaded === false ? "existing data" : y.provenance.workforce.sheet || "CSV"} · PDP: {run.pdp_uploaded === false ? "retained" : y.provenance.pdp.sheet || "CSV"}</p>
        {run.workforce_uploaded !== false && y.provenance.workforce.ignored_columns?.length ? <p className="data-caption" role="note">Not imported (outside the approved Workforce fields): {y.provenance.workforce.ignored_columns.join(", ")}</p> : null}
        <ul>{y.validation.issues.map((issue, i) => <li key={i}>{issueLabels[issue.code] || issue.code.replaceAll("_", " ")} ({issue.count}){issue.severity === "error" ? " — correction required" : ""}</li>)}</ul>
        {y.provenance.position_resolutions.map(r => <p className="data-caption" key={r.employee_id}>{r.employee_id}: {r.selected_employee_id ? `first-listed manager ${r.selected_employee_id}` : "manager position outside extract"}</p>)}
        {y.provenance.source_review_checks?.map((c, i) => <p className="data-caption" key={i}>{c.employee_id}: {c.note}</p>)}
      </details>)}
      {run.status !== "committed" ? <>{warnings ? <label className="reconcile-check"><input type="checkbox" checked={ack} disabled={busy} onChange={e => setAck(e.target.checked)} />I’ve reviewed the warnings and population changes.</label> : null}
      <button className="primary" disabled={busy || !run.valid || run.status !== "validated" || (!!warnings && !ack)} onClick={() => void perform(load)}>{busy ? "Loading…" : "Load shared data"}</button></> : <p role="status">Selected extracts loaded successfully.</p>}
    </section> : null}
  </section>;
}
