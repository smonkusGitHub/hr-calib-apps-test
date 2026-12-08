import { useEffect, useState } from "react";
import { apiRequest } from "../api";

type Band = {label:string; upper:number|null};
type Settings = {revision:number; age:Band[]; tenure:Band[]};
export function CategoryBandSettings() {
  const [settings,setSettings] = useState<Settings|null>(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState(""), [message,setMessage] = useState("");
  async function load() {
    setBusy(true); setError(""); setMessage("");
    try { setSettings(await (await apiRequest("/settings/category-bands")).json()); }
    catch(e) {setError((e as Error).message);} finally {setBusy(false);}
  }
  useEffect(() => {void load();},[]);
  function update(key:"age"|"tenure", bands:Band[]) {setSettings(s => s ? {...s,[key]:bands} : s);setMessage("");}
  const invalid = settings ? (["age","tenure"] as const).map(key => {
    const bands = settings[key], limits = bands.slice(0,-1).map(b => b.upper);
    if (bands.some(b => !b.label.trim()) || new Set(bands.map(b => b.label.trim().toLowerCase())).size !== bands.length) return `${key === "age" ? "Age" : "Tenure"} bands need unique labels.`;
    if (limits.some((v,i) => v == null || !Number.isFinite(v) || v <= 0 || v > 150 || (i > 0 && v <= limits[i-1]!))) return `${key === "age" ? "Age" : "Tenure"} upper limits must increase in order.`;
    return "";
  }).find(Boolean) : "";
  async function save() {
    if (!settings || invalid) return;
    setBusy(true); setError("");setMessage("");
    try {setSettings(await (await apiRequest("/settings/category-bands",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(settings)})).json());setMessage("Bands saved. They apply to filters and curve comparisons when you return to calibration.");}
    catch(e) {setError((e as Error).message);} finally {setBusy(false);}
  }
  return <section className="category-band-settings">
    <div className="loaded-heading"><div><span className="section-kicker">Shared categories</span><h2>Categories & bands</h2><p>Group employees for filters and curve comparisons.</p></div></div>
    <p className="muted band-settings-note">Each band starts where the previous one ends. Upper limits are exclusive; the final band has no upper limit. Missing values appear as Not supplied.</p>
    {error ? <p className="form-notice error" role="alert">{error}</p> : null}
    {settings ? <div className="band-settings-grid">{(["age","tenure"] as const).map(key => <section className="card band-settings-card" key={key}>
      <h3>{key === "age" ? "Age bands" : "Tenure bands"}</h3>
      <div className="band-settings-columns"><span>Label</span><span>Under (years)</span><span /></div>
      {settings[key].map((band,i) => <div className="band-settings-row" key={i}>
        <input className="clean-input" aria-label={`${key} band ${i+1} label`} value={band.label} maxLength={60} disabled={busy} onChange={e => update(key,settings[key].map((b,j) => j === i ? {...b,label:e.target.value} : b))} />
        {i < settings[key].length-1 ? <input className="clean-input" aria-label={`${key} band ${i+1} upper limit`} type="number" min="0.1" max="150" step="any" disabled={busy} value={band.upper ?? ""} onChange={e => update(key,settings[key].map((b,j) => j === i ? {...b,upper:e.target.value === "" ? null : Number(e.target.value)} : b))} /> : <span className="band-no-limit">No upper limit</span>}
        <button className="icon-btn" aria-label={`Remove ${key} band ${i+1}`} disabled={busy || settings[key].length <= 2 || i === settings[key].length-1} onClick={() => update(key,settings[key].filter((_,j) => j!==i))}>×</button>
      </div>)}
      <button className="ghost" disabled={busy || settings[key].length >= 12} onClick={() => {const bands=settings[key];update(key,[...bands.slice(0,-1),{label:`Band ${bands.length}`,upper:(bands[bands.length-2].upper || 0)+(key === "age" ? 10 : 2)},bands[bands.length-1]]);}}>+ Add band</button>
    </section>)}</div> : <p role="status">Loading bands…</p>}
    {invalid ? <p className="form-notice" role="status">{invalid}</p> : null}
    {message ? <p className="form-notice success" role="status">{message}</p> : null}
    <div className="band-settings-actions"><button className="primary" disabled={busy || !settings || !!invalid} onClick={() => void save()}>{busy ? "Saving…" : "Save bands"}</button><button className="ghost" disabled={busy} onClick={() => void load()}>Reload saved bands</button></div>
  </section>;
}
