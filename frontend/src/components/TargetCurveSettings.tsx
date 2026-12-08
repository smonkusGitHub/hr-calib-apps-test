import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { DEFAULT_TARGET, SCALE, TARGETS } from "../constants";
import type { ReviewCycle } from "./ExtractLoader";

export function TargetCurveSettings({ cycle, onSaved }: { cycle: ReviewCycle; onSaved: () => Promise<void> }) {
  const saved = cycle.target_distribution || TARGETS[DEFAULT_TARGET];
  const key = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved.map(String));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { setDraft((JSON.parse(key) as number[]).map(String)); }, [cycle.id, key]);
  const values = draft.map(Number);
  const hundredths = draft.map((value) => Math.round(Number(value) * 100));
  const total = hundredths.reduce((sum, value) => sum + value, 0) / 100;
  const valid = draft.every((value) => /^(?:\d{1,3})(?:\.\d{1,2})?$/.test(value) && Number(value) >= 0 && Number(value) <= 100) && total === 100;
  const dirty = !cycle.target_distribution || values.some((value, i) => value !== saved[i]);
  async function save() {
    if (!valid || cycle.locked) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await apiRequest(`/review-cycles/${encodeURIComponent(cycle.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target_distribution: values }) });
      await onSaved(); setMessage(`Target curve saved for ${cycle.name}.`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <details className="target-curve-settings">
    <summary><strong>Target curve</strong><span>{saved.map((value) => `${value}%`).join(" · ")}</span><small>{cycle.target_distribution ? "Saved for this review" : "Default · not yet saved"}</small></summary>
    <div className="target-curve-editor"><p>Set the share of rated employees at each rating. Percentages must total 100%.</p>
      <div className="target-weight-inputs">{SCALE.map((point, index) => <label key={point.v}><span><i style={{ background: point.color, color: point.ink }}>{point.v}</i>{point.label}</span>
        <div><input type="number" aria-label={`${cycle.name} rating ${point.v} target percentage`} min={0} max={100} step={0.01} value={draft[index]} disabled={busy || cycle.locked} onChange={(e) => { setDraft(draft.map((value, i) => i === index ? e.target.value : value)); setError(""); setMessage(""); }} /><span>%</span></div>
      </label>)}</div>
      <div className="target-weight-bar" aria-hidden="true">{values.map((value, i) => <span key={SCALE[i].v} style={{ flex: Number.isFinite(value) && value > 0 ? value : 0, background: SCALE[i].color }} />)}</div>
      <div className="target-curve-save"><span className={valid ? "valid" : "invalid"}>Total {Number.isFinite(total) ? total : "—"}%{!valid ? " · must equal 100%" : ""}</span>
        <button className="primary" disabled={busy || cycle.locked || !valid || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save target"}</button></div>
      {cycle.locked ? <p className="data-caption">Unlock this review to edit its target.</p> : null}
      {error ? <p role="alert" className="form-notice error">{error}</p> : null}{message ? <p role="status" className="form-notice success">{message}</p> : null}
      <p className="data-caption">Curve uses these weights for the selected rated population. Saving a target does not change employee ratings.</p>
    </div>
  </details>;
}
