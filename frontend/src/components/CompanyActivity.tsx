import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../api";
import { ActivityDetails, type ActivityEntry } from "./ActivityDetails";
import { ActivityList } from "./ActivityList";

const LIMIT = 500;

/** Configure navigation button for the administrator Activity tab (company mode). */
export function CompanyActivityTab({ selected, onSelect }: { selected: boolean; onSelect: () => void }) {
  return <button className={selected ? "selected" : ""} aria-pressed={selected} onClick={onSelect}><strong>Activity</strong><span>Changes & audit</span></button>;
}

/** Uploads, access changes and calibration decisions from GET /api/admin/activity (administrators only). */
export function CompanyActivity() {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [detail, setDetail] = useState<ActivityEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const response = await apiRequest(`/admin/activity?limit=${LIMIT}`);
      setEntries(await response.json());
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return <section className="card activity-settings">
    <div className="loaded-heading"><div><h2>Activity</h2><p>Uploads, access changes and calibration decisions, with the account responsible.</p></div>
      <button className="ghost" disabled={busy} onClick={() => void load()}>Refresh</button></div>
    {error ? <p role="alert" className="form-notice error">{error}</p> : null}
    <ActivityList entries={entries} onSelect={setDetail} />
    {entries.length >= LIMIT ? <p className="data-caption">Showing the {LIMIT} most recent activities.</p> : null}
    {detail ? <ActivityDetails entry={detail} onClose={() => setDetail(null)} /> : null}
  </section>;
}
