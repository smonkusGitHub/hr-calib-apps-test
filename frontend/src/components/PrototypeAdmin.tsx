import {ThemeSettings} from "./ThemeSettings";
import { ActivityDetails, type ActivityEntry } from "./ActivityDetails";
import { ActivityList } from "./ActivityList";
import { CategoryBandSettings } from "./CategoryBandSettings";
import { ContentEditor } from "./ContentEditor";
import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { ExtractLoader, type OrganisationPerson } from "./ExtractLoader";
import type { TestAccount } from "./AccountMenu";
import { ExtractDataViewer } from "./ExtractDataViewer";
import { LockAccess } from "./LockAccess";

type Grant = { manager_employee_id: string; can_calibrate: boolean };
type Audit = ActivityEntry;
type Team = OrganisationPerson;
type Tab = "theme" | "categories" | "definitions" | "data" | "view-data" | "reviews" | "access" | "lock-access" | "activity";

export function PrototypeAdmin({ onClose, onViewCalibration }: { onClose: () => void; onViewCalibration?: (cycleId: string) => void }) {
  const [activityDetail,setActivityDetail]=useState<Audit|null>(null);
  const [tab, setTab] = useState<Tab>("data");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [people, setPeople] = useState<OrganisationPerson[]>([]);
  const [accounts, setAccounts] = useState<TestAccount[]>([]);
  const [entries, setEntries] = useState<Audit[]>([]);
  const [root, setRoot] = useState("");
  const [canCalibrate, setCanCalibrate] = useState(true);
  const [profileId, setProfileId] = useState("demo-finance-manager");
  const [mappedId, setMappedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function refresh() {
    const [g, t, a, o, p] = await Promise.all([apiRequest("/prototype/grants"), apiRequest("/teams"), apiRequest("/prototype/audit"), apiRequest("/imports/organisation"), apiRequest("/prototype/profiles")]);
    const nextTeams = await t.json(); setGrants(await g.json()); setTeams(nextTeams); setEntries(await a.json());
    setPeople((await o.json()).people); setAccounts(await p.json());
    setRoot((current) => nextTeams.some((team: Team) => team.employee_id === current) ? current : nextTeams[0]?.employee_id || "");
  }
  useEffect(() => { if (tab === "access" || tab === "activity") void refresh().catch((e: Error) => setError(e.message)); }, [tab]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); await refresh(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function grant() {
    await apiRequest("/admin/users/demo-hr-partner/teams", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ manager_employee_id: root, can_calibrate: canCalibrate }) });
    setMessage("HR team access saved. The assigned descendants are available immediately.");
  }
  async function revoke(manager: string) {
    await apiRequest(`/admin/users/demo-hr-partner/teams/${encodeURIComponent(manager)}`, { method: "DELETE" });
    setMessage("Team access removed.");
  }
  const hr = accounts.find((account) => account.role === "hr_partner");
  const choices = profileId === "demo-hr-partner" ? people : teams;
  return <div className="configuration-page">
    <div className="configuration-heading"><div><span className="section-kicker">Organisation settings</span><h1>Configure</h1><p>Manage shared data, review years and who can see each team.</p></div><button className="ghost" onClick={onClose}>Return to calibration</button></div>
    <div className="configuration-layout"><aside className="configuration-sections" aria-label="Configuration sections">
      {([ ["data", "Data", "Workforce & PDP"], ["view-data", "View data", "Extracts & columns"], ["reviews", "Reviews", "Years & comparisons"], ["categories", "Categories & bands", "Age, tenure & groupings"], ["theme", "Theme & colours", "Appearance & highlights"], ["definitions", "Definitions", "Rating labels & guidance"], ["access", "Access", "Accounts & HR teams"], ["lock-access", "Lock access", "Calibration locks"], ["activity", "Activity", "Changes & audit"] ] as const).map(([key, label, detail]) => <button key={key} className={tab === key ? "selected" : ""} aria-pressed={tab === key} onClick={() => { setTab(key); setError(""); setMessage(""); }}><strong>{label}</strong><span>{detail}</span></button>)}
    </aside><div className="configuration-content">{tab === "theme" ? <ThemeSettings/> : null}{tab === "categories" ? <CategoryBandSettings /> : null}{tab === "definitions" ? <ContentEditor kind="definitions" /> : null}
      {error ? <p role="alert" className="form-notice error">{error}</p> : null}{message ? <p role="status" className="form-notice success">{message}</p> : null}
      {tab === "view-data" ? <ExtractDataViewer /> : tab === "data" || tab === "reviews" ? <ExtractLoader key={tab} section={tab} onViewCalibration={onViewCalibration} /> : tab === "lock-access" ? <LockAccess /> : tab === "access" ? <>
        <section className="card access-settings"><h2>Test accounts</h2><p>Link each account to an employee in the shared organisation. Managers see every reporting level below them and exclude their own record.</p>
          <div className="account-summary-grid">{accounts.map((a) => <div key={a.id}><span>{a.role.replaceAll("_", " ")}</span><strong>{a.name}</strong><small>{a.employee_count ?? 0} people{a.reporting_levels ? ` · ${a.reporting_levels} levels` : ""}</small></div>)}</div>
          <div className="access-form"><label>Account<select className="clean-input" aria-label="Account mapping" disabled={busy} value={profileId} onChange={(e) => { setProfileId(e.target.value); setMappedId(""); }}><option value="demo-finance-manager">First manager</option><option value="demo-member-manager">Second manager</option><option value="demo-hr-partner">HR partner</option></select></label>
            <label>Employee<select className="clean-input" aria-label="Employee mapping" value={mappedId} disabled={busy} onChange={(e) => setMappedId(e.target.value)}><option value="">Choose an employee</option>{choices.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.name} · {p.department}{p.employee_count ? ` · ${p.employee_count} people · ${p.reporting_levels} levels` : ""}</option>)}</select></label>
            <button className="primary" disabled={busy || !mappedId} onClick={() => void run(async () => { await apiRequest("/prototype/persona-mapping", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile_id: profileId, employee_id: mappedId }) }); setMappedId(""); setMessage("Account linked. Change account using the icon in the top menu."); })}>Save account</button>
          </div><p className="data-caption">Test account switching does not verify employer identity. HR grants remain separate from the employee mapping.</p>
        </section>
        <section className="card access-settings"><h2>HR team access</h2><p>{hr?.name || "HR partner"} receives only the manager scopes assigned here. Their own record is always excluded.</p>
          <table><thead><tr><th>Manager scope</th><th>Permission</th><th /></tr></thead><tbody>{grants.map((g) => <tr key={g.manager_employee_id}><td>{teams.find((t) => t.employee_id === g.manager_employee_id)?.name || g.manager_employee_id}</td><td>{g.can_calibrate ? "View and calibrate" : "View only"}</td><td><button className="ghost" disabled={busy} onClick={() => void run(() => revoke(g.manager_employee_id))}>Revoke</button></td></tr>)}</tbody></table>
          {!grants.length ? <p>No team access has been assigned.</p> : null}
          <div className="access-form"><label>Manager<select className="clean-input" aria-label="HR manager scope" value={root} disabled={busy} onChange={(e) => setRoot(e.target.value)}>{teams.map((t) => <option key={t.employee_id} value={t.employee_id}>{t.name}{t.employee_count !== undefined ? ` · ${t.employee_count} people · ${t.reporting_levels} levels` : ""}</option>)}</select></label>
            <label>Permission<select className="clean-input" aria-label="HR permission" value={canCalibrate ? "edit" : "view"} disabled={busy} onChange={(e) => setCanCalibrate(e.target.value === "edit")}><option value="edit">View and calibrate</option><option value="view">View only</option></select></label>
            <button className="primary" disabled={busy || !root} onClick={() => void run(grant)}>Save team grant</button>
          </div>
        </section>
      </> : tab === "activity" ? <section className="card activity-settings"><div className="loaded-heading"><div><h2>Activity</h2><p>Uploads, access changes and calibration decisions, with the account responsible.</p></div><button className="ghost" disabled={busy} onClick={() => void run(refresh)}>Refresh</button></div>
        <ActivityList entries={entries} onSelect={setActivityDetail}/>
      </section> : null}
    </div></div>
    {activityDetail ? <ActivityDetails entry={activityDetail} onClose={()=>setActivityDetail(null)}/> : null}
  </div>;
}
