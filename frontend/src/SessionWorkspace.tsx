import { useEffect, useState } from "react";
import App from "./App";
import { apiRequest } from "./api";
import type { CurrentUser } from "./AuthGate";
import { PrototypeAdmin } from "./components/PrototypeAdmin";
import { type CycleList } from "./components/ExtractLoader";
import { CompanyConfiguration } from "./components/CompanyConfiguration";
import { AccountMenu, type TestAccount } from "./components/AccountMenu";
import { EmptyCalibration } from "./components/EmptyCalibration";
import { SessionPreparation, type SessionCandidate } from "./components/SessionPreparation";
import { ChoiceMenu } from "./components/ChoiceMenu";
import type { CalibrationSession, View } from "./types";

type Team = { employee_id: string; name: string; department?: string | null };
/** Searchable manager choice: name, employee ID and department, so duplicate names stay distinguishable. */
const teamLabel = (t: Team, own: boolean) => `${t.name}${own ? " (your team)" : "'s team"} · ${t.employee_id}${t.department ? ` · ${t.department}` : ""}`;

export function SessionWorkspace({ user, name, onSignOut, prototype = false, onSwitch }: { user: CurrentUser; name: string; onSignOut: () => void; prototype?: boolean; onSwitch?: (account: TestAccount) => void }) {
  const [sessions, setSessions] = useState<CalibrationSession[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sessionMessage, setSessionMessage] = useState("");
  const [candidates, setCandidates] = useState<SessionCandidate[]>([]);
  const [candidateScope, setCandidateScope] = useState("");
  const [sessionName, setSessionName] = useState("");
  const [root, setRoot] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accessRevision, setAccessRevision] = useState("");
  const [adminOpen, setAdminOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [cycleList, setCycleList] = useState<CycleList>({ cycles: [], active_cycle_id: null, revision: 0 });
  const [cycleId, setCycleId] = useState<string | null>(null);
  const [cycleChosen, setCycleChosen] = useState(false);
  const [initialised, setInitialised] = useState(false);
  const [startView, setStartView] = useState<View>("home");
  // Manager-proxy perspective: one authorised manager's descendant team. Narrows the view only;
  // the server still decides who is visible and editable, and actions stay attributed to the signed-in person.
  const [proxyId, setProxyId] = useState<string | null>(null);
  const proxy = proxyId && teams.some((t) => t.employee_id === proxyId) ? proxyId : null;
  const active = sessions.find((s) => s.id === activeId);
  const preparing = workspaceOpen && !adminOpen && !creating && active?.team_current !== false && Boolean(active?.can_prepare);
  const expectedCandidateScope = `${activeId}:${active?.revision}:${accessRevision}`;

  useEffect(() => {
    let alive = true;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const [response, cycleResponse] = await Promise.all([apiRequest("/sessions"), apiRequest("/review-cycles")]);
        const next: CalibrationSession[] = await response.json();
        const nextCycles: CycleList = await cycleResponse.json();
        if (alive) {
          setSessions(next);
          setCycleList(nextCycles);
          setInitialised(true);
          if (!cycleChosen || !cycleId || !nextCycles.cycles.some((cycle) => cycle.id === cycleId)) setCycleId(nextCycles.active_cycle_id);
          setAccessRevision(response.headers.get("X-Access-Revision") || "");
          setBlocked(Boolean(activeId && !next.some((s) => s.id === activeId && s.team_current !== false)));
        }
      } catch (e) {
        if (alive) { setBlocked(true); setError((e as Error).message); }
      } finally { refreshing = false; }
    }
    void refresh();
    // Remote exclusions remount App, discarding loaded records, drawers and reports.
    const interval = window.setInterval(() => void refresh(), 3000);
    return () => { alive = false; window.clearInterval(interval); };
  }, [activeId, cycleChosen, cycleId]);

  useEffect(() => {
    apiRequest("/teams").then((r) => r.json()).then(setTeams).catch((e: Error) => setError(e.message));
  }, [accessRevision]);

  // A calibration lock or unlock changes the access revision, so re-read the account's lock state then.
  const [calibrationLocked, setCalibrationLocked] = useState(Boolean(user.calibration_locked));
  useEffect(() => {
    if (!accessRevision) return;
    let alive = true;
    apiRequest("/me").then((r) => r.json()).then((me: { calibration_locked?: boolean }) => { if (alive) setCalibrationLocked(Boolean(me.calibration_locked)); })
      .catch(() => undefined);   // the server still refuses every change; this only drives the banner
    return () => { alive = false; };
  }, [accessRevision]);

  useEffect(() => {
    if (!preparing || !activeId || blocked) return;
    const controller = new AbortController();
    apiRequest(`/sessions/${encodeURIComponent(activeId)}/candidates`, { signal: controller.signal })
      .then((response) => response.json()).then((rows: SessionCandidate[]) => {
        if (!controller.signal.aborted) { setCandidates(rows); setCandidateScope(expectedCandidateScope); }
      }).catch((e: Error) => {
        if (!controller.signal.aborted) { setCandidates([]); setBlocked(true); setError(e.message); }
      });
    return () => controller.abort();
  }, [preparing, activeId, active?.revision, accessRevision, blocked]);

  async function saveExclusion(candidate: SessionCandidate, hideSelf: boolean, hideTeam: boolean, remove = false) {
    if (!activeId || busy) return false;
    setBusy(true); setError(null);
    try {
      const revision = active?.revision;
      const response = await apiRequest(`/sessions/${encodeURIComponent(activeId)}/exclusion-choices/${encodeURIComponent(candidate.employee_id)}${remove && revision ? `?expected_revision=${revision}` : ""}`, {
        method: remove ? "DELETE" : "PUT", headers: { "Content-Type": "application/json" }, body: remove ? undefined : JSON.stringify({ hide_self: hideSelf, hide_team: hideTeam, expected_revision: revision }),
      });
      const result = await response.json();
      setCandidates(result.candidates);
      setCandidateScope(`${activeId}:${result.revision}:${accessRevision}`);
      setSessions((rows) => rows.map((s) => s.id === activeId ? { ...s, revision: result.revision } : s));
      return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }

  async function create() {
    setBusy(true); setError(null);
    try {
      const response = await apiRequest("/sessions", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName.trim(), manager_employee_id: root, cycle_id: cycleId }) });
      const session: CalibrationSession = await response.json();
      setSessions((rows) => [...rows, session]); setActiveId(session.id); setCreating(false); setWorkspaceOpen(true); setStartView("matrix"); setSessionMessage("View created. Configure visibility below, then open calibration."); setSessionName(""); setRoot("");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function deleteView() {
    if (!active?.can_remove || busy) return;
    const selected = active;
    setBusy(true); setError(null);
    try {
      await apiRequest(`/sessions/${encodeURIComponent(selected.id)}`, { method: "DELETE" });
      setSessions((rows) => rows.filter((row) => row.id !== selected.id));
      setActiveId(null); setCandidates([]); setBlocked(false); setConfirmDelete(false);
      const review = cycleList.cycles.some((cycle) => cycle.id === selected.cycle_id) ? selected.cycle_id! : cycleList.active_cycle_id;
      setCycleId(review); setCycleChosen(Boolean(review));
      setSessionMessage("View deleted. Employee data, ratings and audit history are retained.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const management = preparing || creating;
  function closeSettings() {
    setWorkspaceOpen(false); setCreating(false); setConfirmDelete(false); setCandidates([]); setError(null); setStartView("matrix");
  }
  function openCalibration(selectedCycle = cycleList.active_cycle_id) {
    setActiveId(null); setCycleId(selectedCycle); setCycleChosen(Boolean(selectedCycle));
    setCreating(false); setCandidates([]); setBlocked(false); setError(null);
    setStartView("matrix"); setAdminOpen(false); setConfirmDelete(false); setWorkspaceOpen(false);
  }
  const workspaceTools = <div className="workspace-context">
        <label>Review cycle <select className="select" aria-label="Review cycle" value={active?.cycle_id || cycleId || ""} disabled={busy || Boolean(active?.cycle_id)} onChange={(e) => {
          setCycleId(e.target.value || null); setCycleChosen(true); setError(null);
        }}>
          {!cycleList.active_cycle_id ? <option value="">No extracts loaded</option> : null}
          {active?.cycle_id && !cycleList.cycles.some((c) => c.id === active.cycle_id) ? <option value={active.cycle_id}>Previous review</option> : null}
          {cycleList.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}{c.locked ? " (locked)" : ""}</option>)}
        </select></label>
        <label>View <select className="select" aria-label="Team or session" value={activeId || ""} disabled={busy} onChange={(e) => {
          setActiveId(e.target.value || null); setCreating(false); setAdminOpen(false); setConfirmDelete(false); setCandidates([]); setSessionMessage(""); setError(null); setBlocked(false);
        }}>
          <option value="">See all employees</option>
          {sessions.filter((s) => s.team_current !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {sessions.some((s) => s.team_current === false && s.can_remove) ? <optgroup label="Previous teams">{sessions.filter((s) => s.team_current === false && s.can_remove).map((s) => <option key={s.id} value={s.id}>{s.name} (team no longer current)</option>)}</optgroup> : null}
        </select></label>
        {teams.length ? <div className="session-manager-choice"><span>Manager proxy</span><ChoiceMenu label="Manager proxy" searchable disabled={busy} value={proxy || ""}
          options={[{ value: "", label: "All my authorised teams" }, ...teams.map((t) => ({ value: t.employee_id, label: teamLabel(t, t.employee_id === user.employee_id) }))]}
          onChange={(value) => { setProxyId(value || null); setError(null); }} /></div> : null}
        {active?.can_remove ? <button className="ghost session-remove" disabled={busy} onClick={() => { setConfirmDelete(true); setError(null); }}>Delete view</button> : null}
        <button className="ghost context-session-button" disabled={busy} onClick={() => {
          const review = cycleList.cycles.some((cycle) => cycle.id === active?.cycle_id) ? active!.cycle_id! : cycleId || cycleList.active_cycle_id;
          setCycleId(review); setCycleChosen(Boolean(review)); setActiveId(null); setBlocked(false); setCreating(true); setAdminOpen(false); setConfirmDelete(false); setSessionMessage(""); setError(null);
        }}>New session</button>
      </div>;
  const settingsContent = adminOpen ? (prototype ? <PrototypeAdmin onClose={() => openCalibration()} onViewCalibration={openCalibration} /> : <CompanyConfiguration onViewCalibration={openCalibration} />) : preparing ? <>
    {error ? <p className="form-notice error" role="alert">{error}</p> : candidateScope !== expectedCandidateScope ? <p className="form-notice" role="status">Loading view settings…</p> : null}
    <SessionPreparation embedded name={active?.name || "session"} candidates={candidateScope === expectedCandidateScope ? candidates : []} busy={busy || candidateScope !== expectedCandidateScope} onSave={saveExclusion}
      onClose={closeSettings} />
  </> : management ? (
        <section className="card session-preparation">
          {creating ? <>
            <h2>New calibration session</h2>
            <div className="session-create-fields"><label>Session name <input className="clean-input" value={sessionName} onChange={(e) => setSessionName(e.target.value)} /></label>{" "}
            <div className="session-manager-choice"><span>Manager</span><ChoiceMenu label="Session manager" searchable placeholder="Select a team" value={root}
              options={teams.map((t) => ({ value: t.employee_id, label: teamLabel(t, t.employee_id === user.employee_id) }))} onChange={setRoot} /></div></div>
            <button className="primary" disabled={busy || !root || !sessionName.trim()} onClick={() => void create()}>Create session</button>
          </> : null}
        </section>
      ) : null;
  const panel = adminOpen ? settingsContent : workspaceOpen ? <section className="view-settings-page">
    <div className="loaded-heading"><div><span className="section-kicker">Your calibration workspace</span><h1>View settings</h1><p>Choose a review cycle, switch views and edit your sessions.</p></div><button className="ghost" disabled={busy || active?.team_current === false} onClick={closeSettings}>Open calibration</button></div>
    <div className="card view-settings-surface">
      <div className="view-settings-controls">{workspaceTools}</div>
      {confirmDelete && active?.can_remove ? <div className="session-remove-confirm" role="group" aria-label={`Confirm deletion of ${active.name}`}>
        <p>Delete <strong>{active.name}</strong> for all participants? Employee data, ratings and audit history will be retained.</p>
        <div><button className="ghost" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep view</button><button className="primary" disabled={busy} onClick={() => void deleteView()}>{busy ? "Deleting…" : "Delete selected view"}</button></div>
      </div> : null}
      {sessionMessage ? <p className="form-notice success" role="status">{sessionMessage}</p> : null}
      {!preparing && error ? <p className="form-notice error" role="alert">{error}</p> : null}
      {active?.team_current === false ? <p className="view-settings-hint">This view’s team is no longer current. You can delete the saved view or choose another view to edit.</p> : settingsContent}
      {!creating && !preparing && active?.team_current !== false ? <p className="view-settings-hint">{active ? `This is a shared view. Its owner or a session editor manages employee exclusions.` : "Choose a saved view to edit or delete it, or create a new session."}</p> : null}
    </div>
  </section> : null;
  const account = <AccountMenu user={user} name={name} onSignOut={onSignOut} onSwitch={onSwitch} />;
  // An import may retire the selected session team while the administrator is
  // still on Data. Keep its success screen available to open the new population.
  const unavailable = blocked && ((!adminOpen && !workspaceOpen) || active?.team_current !== false || Boolean(error));
  return unavailable || !initialised ? <div className="workspace-unavailable">
    <div className="unavailable-account">{account}</div>
    {error ? <p role="alert">{error}</p> : null}
    <p>{blocked ? active?.team_current === false ? "This session’s team is no longer in the current Workforce extract. Start a new session for a current team." : "Access to this view is unavailable. Select another authorised view or sign in again." : "Loading authorised workspace…"}</p>
    {blocked ? <button className="ghost" onClick={() => openCalibration()}>Return to my teams</button> : null}
  </div> : <App canEditContent={user.role === "administrator"} key={adminOpen ? `${user.id}:configuration` : workspaceOpen ? `${user.id}:views:${activeId}:${accessRevision}` : `${user.id}:${accessRevision}:${activeId || "personal"}:${active?.revision || 0}:${active?.cycle_id || cycleId}:${cycleList.revision}:${proxy || "all"}`}
    sessionId={activeId} cycleId={active?.cycle_id || cycleId} account={account}
    viewerEmployeeId={user.employee_id ?? null} perspectiveRootId={proxy} viewName={active?.name ?? null} calibrationLocked={calibrationLocked}
    rootChoices={teams.map((t) => ({ v: t.employee_id, l: t.name }))}
    targetDistribution={cycleList.cycles.find((cycle) => cycle.id === (active?.cycle_id || cycleId))?.target_distribution}
    targetCycleName={cycleList.cycles.find((cycle) => cycle.id === (active?.cycle_id || cycleId))?.name}
    workspaceOpen={workspaceOpen} onWorkspaceSettings={() => { setWorkspaceOpen(true); setAdminOpen(false); setConfirmDelete(false); setSessionMessage(""); setCreating(false); setError(null); }}
    panel={panel} configureOpen={adminOpen} initialView={startView}
    emptyState={<EmptyCalibration role={user.role} scope={user.scope} session={Boolean(activeId)} hasData={Boolean(cycleList.active_cycle_id)} onCurrent={() => openCalibration()} onConfigure={user.role === "administrator" ? () => setAdminOpen(true) : undefined} />}
    onConfigure={user.role === "administrator" ? () => { setAdminOpen(true); setWorkspaceOpen(false); setCreating(false); setConfirmDelete(false); } : undefined}
    onNavigate={(next) => { setStartView(next); setWorkspaceOpen(false); setAdminOpen(false); setCreating(false); setConfirmDelete(false); setCandidates([]); }} />;
}
