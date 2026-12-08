import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiRequest } from "../api";
import { scopeExplanation, type ScopeStatus } from "../scope";

export type Role = "manager" | "hr_partner" | "administrator";
export type AccountGrant = { manager_employee_id: string; manager_name: string | null; manager_current: boolean; can_calibrate: boolean };
export type Account = {
  id: string; object_id: string; role: Role; active: boolean; employee_id: string | null; employee_name: string | null; employee_email?: string | null;
  employee_current: boolean; is_self: boolean; grants: AccountGrant[]; scope: { status: ScopeStatus | "inactive"; employee_count: number };
  proxy_count?: number; default_access?: boolean;
  /** Calibration changes are locked by an administrator (separate from deactivation). */
  calibration_locked?: boolean;
  /** Deactivated records only: removing the record lets this person back in through default manager access. */
  regains_default_access_if_removed?: boolean;
};
export type Person = { employee_id: string; name: string; department: string; position_title: string; has_reports: boolean; entra_object_id?: string | null };
type Search = { total: number; people: Person[] };
type Feedback = { kind: "success" | "error"; text: string } | null;
/** Runs a save, then reports the outcome next to the button that started it. */
type Run = (action: () => Promise<string>, report: (feedback: Feedback) => void) => void;

const ROLE_LABELS: Record<Role, string> = { manager: "Manager", hr_partner: "HR partner", administrator: "Administrator" };
const ROLES: readonly Role[] = ["manager", "hr_partner", "administrator"];
const isRole = (value: string): value is Role => ROLES.some((role) => role === value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const accountName = (a: Account) => a.employee_name || (a.role === "administrator" ? "Administrator (no employee record)" : "Not linked to an employee");
/** Every word must appear in the account's name, employee ID or email (case-insensitive). */
export function accountMatches(account: Account, query: string): boolean {
  const haystack = [accountName(account), account.employee_id, account.employee_email].filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

function FeedbackLine({ feedback }: { feedback: Feedback }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (feedback) ref.current?.scrollIntoView?.({ block: "nearest" }); }, [feedback]);
  if (!feedback) return null;
  return <p ref={ref} role={feedback.kind === "error" ? "alert" : "status"} className={`form-notice ${feedback.kind}`}>{feedback.text}</p>;
}

/** Searches every current employee by name or employee ID; results are a short list, not a dropdown. */
export function EmployeeSearch({ label, selected, onSelect, managersOnly = false, disabled }: {
  label: string; selected: Person | null; onSelect: (person: Person | null) => void; managersOnly?: boolean; disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Search | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (selected || !query.trim()) { setResult(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), limit: "25", ...(managersOnly ? { managers_only: "true" } : {}) });
      apiRequest(`/admin/people?${params}`, { signal: controller.signal })
        .then((r) => r.json()).then((data: Search) => { setResult(data); setError(""); })
        .catch((e: Error) => { if (e.name !== "AbortError") setError(e.message); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, selected, managersOnly]);
  if (selected) {
    return <div className="employee-search selected" aria-label={label}>
      <span className="employee-search-label">{label}</span>
      <div className="employee-search-choice"><strong>{selected.name}</strong><small>{selected.employee_id}{selected.position_title ? ` · ${selected.position_title}` : ""}{selected.department ? ` · ${selected.department}` : ""}</small></div>
      <button type="button" className="ghost" disabled={disabled} onClick={() => { onSelect(null); setQuery(""); }}>Change</button>
    </div>;
  }
  const listId = `${label.replace(/\W+/g, "-").toLowerCase()}-results`;
  return <div className="employee-search">
    <label>{label}<input className="clean-input" role="combobox" aria-expanded={Boolean(result?.people.length)} aria-controls={listId}
      aria-label={`Search ${label.toLowerCase()}`} value={query} disabled={disabled} placeholder="Type a name or employee ID" onChange={(e) => setQuery(e.target.value)} /></label>
    {error ? <p role="alert" className="form-notice error">{error}</p> : null}
    {result ? <>
      <p className="employee-search-count" aria-live="polite">{result.total === 0 ? `No current ${managersOnly ? "managers" : "employees"} match "${query.trim()}".`
        : result.total > result.people.length ? `Showing ${result.people.length} of ${result.total} matches. Keep typing to narrow the list.` : `${result.total} ${result.total === 1 ? "match" : "matches"}.`}</p>
      <ul id={listId} role="listbox" aria-label={`${label} results`} className="employee-search-results">
        {result.people.map((p) => <li key={p.employee_id} role="option" aria-selected={false}>
          <button type="button" disabled={disabled} onClick={() => onSelect(p)}><strong>{p.name}</strong><small>{p.employee_id}{p.position_title ? ` · ${p.position_title}` : ""}{p.department ? ` · ${p.department}` : ""}</small></button>
        </li>)}
      </ul>
    </> : null}
  </div>;
}

function AddAccount({ tenantId, busy, run }: { tenantId: string; busy: boolean; run: Run }) {
  const [objectId, setObjectId] = useState("");
  const [role, setRole] = useState<Role>("manager");
  const [employee, setEmployee] = useState<Person | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const validId = UUID.test(objectId.trim());
  const mapped = employee?.entra_object_id ?? null;
  function chooseEmployee(person: Person | null) {
    setEmployee(person);
    // Selecting an employee fills in their imported Entra identity; the role stays an explicit choice.
    if (person?.entra_object_id) setObjectId(person.entra_object_id);
  }
  function missing(): string {
    if (!tenantId) return "Microsoft sign-in is not configured, so accounts cannot be added.";
    if (!validId) return "Enter the person's Entra Object ID (a 36-character ID such as 35173b79-…), not their email address.";
    if (role !== "administrator" && !employee) return "Managers and HR partners must be linked to their own employee record. Search for it and choose it first.";
    return "";
  }
  return <div className="access-add" role="group" aria-label="Add an account">
    <h3>Add an account</h3>
    <p>Use the person's Microsoft Entra <strong>Object ID</strong> (Entra admin centre → Users → the person). It is not their email address. Managers and HR partners must be linked to their own employee record; uploaded names, emails and role columns never grant access.</p>
    <div className="access-form">
      <label>Entra Object ID<input className="clean-input" aria-label="Entra Object ID" value={objectId} disabled={busy} onChange={(e) => setObjectId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" aria-invalid={objectId !== "" && !validId} /></label>
      <label>Role<select className="clean-input" aria-label="New account role" value={role} disabled={busy} onChange={(e) => { if (isRole(e.target.value)) setRole(e.target.value); }}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></label>
    </div>
    <EmployeeSearch label="Employee record" selected={employee} onSelect={chooseEmployee} disabled={busy} />
    {employee ? mapped
      ? <p className="data-caption" role="note">Entra Object ID filled in from the imported identity mappings{objectId.trim().toLowerCase() !== mapped ? ", but you have changed it. The server will refuse an Object ID that does not match the mapping." : "."}</p>
      : <p className="form-notice" role="note">No Entra identity has been imported for {employee.name}. Import identity mappings above, or enter their Object ID (Entra admin centre → Users → the person → Object ID).</p>
      : null}
    <div className="access-actions">
      <button className="primary" disabled={busy} onClick={() => {
        const problem = missing();
        if (problem) { setFeedback({ kind: "error", text: problem }); return; }
        run(async () => {
          await apiRequest("/admin/users", { method: "POST", ...json({ tenant_id: tenantId, object_id: objectId.trim().toLowerCase(), role, employee_id: employee?.employee_id ?? null }) });
          setObjectId(""); setEmployee(null);
          return "Account added and saved. The person can sign in with Microsoft now.";
        }, setFeedback);
      }}>Add account</button>
    </div>
    <FeedbackLine feedback={feedback} />
  </div>;
}

/** Proxy permissions for one account: complete descendant teams of selected managers, view-only or with calibration. */
function ProxyEditor({ account, busy, run, report }: { account: Account; busy: boolean; run: Run; report: (feedback: Feedback) => void }) {
  const [manager, setManager] = useState<Person | null>(null);
  const [canCalibrate, setCanCalibrate] = useState(false);
  const who = accountName(account);
  const grantPath = `/admin/users/${encodeURIComponent(account.id)}/teams`;
  return <div className="proxy-editor" aria-label={`Proxies for ${who}`}>
    <h4>Proxies</h4>
    <p className="data-caption">A proxy gives this person a selected manager's complete team: everyone below that manager at every level, never their own record. Actions are always recorded as {who}.</p>
    {account.grants.length ? <table className="compact-table" aria-label={`Proxy teams for ${who}`}><tbody>
      {account.grants.map((g) => <tr key={g.manager_employee_id}>
        <td>{g.manager_name || g.manager_employee_id}'s team{g.manager_current ? "" : " (no longer current)"}</td>
        <td><select className="clean-input" aria-label={`Permission for ${who} on ${g.manager_name || g.manager_employee_id}`} value={g.can_calibrate ? "edit" : "view"} disabled={busy}
          onChange={(e) => { const edit = e.target.value === "edit"; run(async () => {
            await apiRequest(grantPath, { method: "PUT", ...json({ manager_employee_id: g.manager_employee_id, can_calibrate: edit }) });
            return `Saved: permission changed to ${edit ? "view and calibrate" : "view only"}.`;
          }, report); }}>
          <option value="view">View only</option><option value="edit">View and calibrate</option>
        </select></td>
        <td><button className="ghost" disabled={busy} onClick={() => run(async () => {
          await apiRequest(`${grantPath}/${encodeURIComponent(g.manager_employee_id)}`, { method: "DELETE" });
          return "Proxy removed and saved.";
        }, report)}>Remove</button></td>
      </tr>)}
    </tbody></table> : <p className="data-caption">No proxies assigned.</p>}
    <EmployeeSearch label="Add a manager's team" selected={manager} onSelect={setManager} managersOnly disabled={busy} />
    <div className="access-actions">
      <label className="inline-select">Permission<select className="clean-input" aria-label={`New proxy permission for ${who}`} value={canCalibrate ? "edit" : "view"} disabled={busy} onChange={(e) => setCanCalibrate(e.target.value === "edit")}>
        <option value="view">View only</option><option value="edit">View and calibrate</option>
      </select></label>
      <button className="primary" disabled={busy} onClick={() => {
        if (!manager) { report({ kind: "error", text: "Search for and choose the manager whose team they can access." }); return; }
        run(async () => {
          await apiRequest(grantPath, { method: "PUT", ...json({ manager_employee_id: manager.employee_id, can_calibrate: canCalibrate }) });
          setManager(null);
          return `Saved: ${who} can ${canCalibrate ? "view and calibrate" : "view"} ${manager.name}'s team. It applies the next time their view loads.`;
        }, report);
      }}>Add proxy</button>
    </div>
  </div>;
}

/** One compact row per account: name, role and status, Access and Proxies counts, and actions. */
function AccountRow({ account, busy, run, reportList }: { account: Account; busy: boolean; run: Run; reportList: (feedback: Feedback) => void }) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [role, setRole] = useState<Role>(account.role);
  const [employee, setEmployee] = useState<Person | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const path = `/admin/users/${encodeURIComponent(account.id)}`;
  const who = accountName(account);
  const access = account.active ? account.scope.employee_count : 0;
  const proxies = account.proxy_count ?? account.grants.length;
  return <li className={`account-row compact${account.active ? "" : " inactive"}`} aria-label={`Account ${who}`}>
    <div className="account-row-main">
      <span className="account-cell account-name"><strong>{who}</strong>{account.is_self ? <span className="pill">You</span> : null}{account.default_access ? <span className="pill" title="Created automatically by default manager access">Default</span> : null}{account.calibration_locked ? <span className="pill locked" title="Can view, filter and export, but not change ratings, rationale, reasons or review eligibility">Calibration locked</span> : null}</span>
      <span className="account-cell account-role">{ROLE_LABELS[account.role]} · <span className={`account-status ${account.active ? "active" : "inactive"}`}>{account.active ? "Active" : "Inactive"}</span></span>
      <span className="account-cell account-count" title="Distinct employee records this account can see (overlapping teams are counted once)"><span className="account-count-label">Access </span>{access}</span>
      <span className="account-cell account-count" title="Manager teams explicitly assigned to this account"><span className="account-count-label">Proxies </span>{proxies}</span>
      <span className="account-row-actions">
        <button className="ghost" disabled={busy} aria-expanded={editing} onClick={() => { setEditing((v) => !v); setFeedback(null); setRole(account.role); setEmployee(null); }}>{editing ? "Close" : "Edit"}</button>
        <button className="ghost" disabled={busy || account.is_self} title={account.is_self ? "You cannot deactivate your own account" : undefined} onClick={() => run(async () => {
          await apiRequest(path, { method: "PATCH", ...json({ active: !account.active }) });
          return account.active ? "Account deactivated and saved. Their access and proxies have been removed." : "Account reactivated and saved. Assign any proxies again.";
        }, setFeedback)}>{account.active ? "Deactivate" : "Reactivate"}</button>
        {account.role === "manager" || account.role === "hr_partner" ? <button className="ghost" disabled={busy} onClick={() => run(async () => {
          await apiRequest(`${path}/calibration-lock`, { method: "PUT", ...json({ locked: !account.calibration_locked }) });
          return account.calibration_locked ? "Calibration unlocked and saved. Their usual calibration rights apply again." : "Calibration locked and saved. They can still view, filter and export.";
        }, setFeedback)}>{account.calibration_locked ? "Unlock calibration" : "Lock calibration"}</button> : null}
        {!account.active && !account.is_self ? <button className="ghost danger" disabled={busy} aria-expanded={removing} onClick={() => { setRemoving((v) => !v); setFeedback(null); }}>{removing ? "Cancel removal" : "Remove"}</button> : null}
      </span>
    </div>
    {removing ? <RemoveAccount account={account} who={who} busy={busy} run={run} reportList={reportList} /> : null}
    {editing ? <div className="account-edit">
      <dl className="account-details-list">
        <div><dt>Employee ID</dt><dd>{account.employee_id ?? "Not linked"}</dd></div>
        <div><dt>Entra Object ID</dt><dd><code>{account.object_id}</code></dd></div>
        {account.employee_email ? <div><dt>Email</dt><dd>{account.employee_email}</dd></div> : null}
        <div><dt>Access</dt><dd>{account.active ? scopeExplanation(account.scope.status, account.role, account.scope.employee_count) : "Cannot sign in. Proxies were removed when the account was deactivated."}</dd></div>
      </dl>
      <div className="access-form">
        <label>Role<select className="clean-input" aria-label={`Role for ${who}`} value={role} disabled={busy || account.is_self} onChange={(e) => { if (isRole(e.target.value)) setRole(e.target.value); }}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></label>
      </div>
      {account.is_self ? <p className="data-caption">You can link your own account to your employee record, but not change your own role.</p> : null}
      <EmployeeSearch label="Linked employee" selected={employee} onSelect={setEmployee} disabled={busy} />
      {employee?.entra_object_id && employee.entra_object_id !== account.object_id
        ? <p className="form-notice error" role="alert">The imported Entra identity for {employee.name} ({employee.entra_object_id}) is different from this account's Object ID, so this link would be refused. Check you have the right person.</p> : null}
      <div className="access-actions">
        <button className="primary" disabled={busy} onClick={() => {
          if (role === account.role && !employee) { setFeedback({ kind: "error", text: "Nothing to save yet. Change the role or choose a linked employee first." }); return; }
          run(async () => {
            await apiRequest(path, { method: "PATCH", ...json({ ...(role !== account.role ? { role } : {}), ...(employee ? { employee_id: employee.employee_id } : {}) }) });
            setEditing(false); setEmployee(null);
            return "Account changes saved.";
          }, setFeedback);
        }}>Save changes</button>
      </div>
      {account.active && (account.role === "manager" || account.role === "hr_partner") ? <ProxyEditor account={account} busy={busy} run={run} report={setFeedback} /> : null}
    </div> : null}
    <FeedbackLine feedback={feedback} />
  </li>;
}

const REMOVE_CONFIRMATION = "REMOVE";

/** Permanently removes a deactivated account record, after a typed confirmation. */
function RemoveAccount({ account, who, busy, run, reportList }: { account: Account; who: string; busy: boolean; run: Run; reportList: (feedback: Feedback) => void }) {
  const [typed, setTyped] = useState("");
  const regains = Boolean(account.regains_default_access_if_removed);
  return <div className="account-edit" role="group" aria-label={`Remove ${who}`}>
    <p className="data-caption">Permanently removes this account record, with its proxies and saved-view memberships. Calibration history and the audit trail keep the recorded name. Employee-to-Entra mappings are kept. Archived saved views it owned move to you; archive any active saved views first.</p>
    {regains ? <p role="alert" className="form-notice error">Default manager access is on and this person is still mapped and current. Once the record is removed, they will get a new default manager account (their reporting team only) the next time they sign in. Keep the record deactivated if they should stay locked out.</p> : null}
    <div className="access-form">
      <label>Type {REMOVE_CONFIRMATION} to confirm<input className="clean-input" aria-label={`Type ${REMOVE_CONFIRMATION} to remove ${who}`} value={typed} disabled={busy} onChange={(e) => setTyped(e.target.value)} /></label>
      <button className="primary danger" disabled={busy || typed !== REMOVE_CONFIRMATION} onClick={() => run(async () => {
        const response = await apiRequest(`/admin/users/${encodeURIComponent(account.id)}/remove`, { method: "POST", ...json({ confirmation: typed }) });
        const result: { regains_default_access: boolean } = await response.json();
        return `${who}: account record removed.${result.regains_default_access ? " They will get a default manager account at their next sign-in." : ""}`;
      }, reportList)}>Remove permanently</button>
    </div>
  </div>;
}

/** The complete account list (the API returns every account in one response), filtered in place. */
function AccountList({ accounts, busy, run }: { accounts: Account[]; busy: boolean; run: Run }) {
  const [query, setQuery] = useState("");
  // Removal results show here: the removed account's own row disappears after the list is re-read.
  const [listFeedback, setListFeedback] = useState<Feedback>(null);
  const q = query.trim();
  const shown = q ? accounts.filter((a) => accountMatches(a, q)) : accounts;
  return <>
    <div className="account-search">
      <label>Search accounts<input className="clean-input" type="search" aria-label="Search accounts" value={query} placeholder="Name, employee ID or email" onChange={(e) => setQuery(e.target.value)} /></label>
      <p className="data-caption" aria-live="polite">{!q ? `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}.`
        : shown.length ? `${shown.length} of ${accounts.length} accounts match "${q}".` : `No accounts match "${q}". Search by name, employee ID or email.`}</p>
    </div>
    <FeedbackLine feedback={listFeedback} />
    {shown.length ? <ul className="account-list compact" aria-label="Account list">
      <li className="account-list-header" aria-hidden="true"><span>Name</span><span>Role · status</span><span>Access</span><span>Proxies</span><span /></li>
      {shown.map((a) => <AccountRow key={a.id} account={a} busy={busy} run={run} reportList={setListFeedback} />)}
    </ul> : null}
  </>;
}

/** Reads an uploaded file as text (FileReader works in every browser and test environment). */
function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsText(file);
  });
}

type MappingRow = { row: number; employee_id: string; object_id: string; employee_name: string | null; status: "add" | "change" | "unchanged" | "error"; previous_object_id: string | null; error: string | null };
type MappingPreview = { sha256: string; rows: number; counts: Record<"add" | "change" | "unchanged" | "error", number>; can_confirm: boolean; results: MappingRow[] };

/** Administrators import "Employee ID,Entra Object ID" so new accounts can fill in the identity. Never grants access. */
export function IdentityMappingImport({ busy, run }: { busy: boolean; run: Run }) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<MappingPreview | null>(null);
  const [coverage, setCoverage] = useState<{ current_employees: number; mapped: number } | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const loadCoverage = () => apiRequest("/admin/identity-mappings").then((r) => r.json()).then(setCoverage).catch(() => undefined);
  useEffect(() => { void loadCoverage(); }, []);
  async function choose(file: File | undefined) {
    setPreview(null); setFeedback(null);
    if (!file) return;
    if (file.size > 2_000_000) { setFeedback({ kind: "error", text: "The file is larger than 2 MB." }); return; }
    setFileName(file.name); setText(await readText(file));
  }
  const changes = preview ? preview.results.filter((r) => r.status !== "unchanged") : [];
  const shown = [...changes.filter((r) => r.status === "error"), ...changes.filter((r) => r.status !== "error")].slice(0, 200);
  return <section className="card access-settings" aria-label="Import identity mappings">
    <h2>Import identity mappings</h2>
    <p>Upload a CSV with exactly two columns, <code>Employee ID,Entra Object ID</code>, using each person's Microsoft Entra <strong>user</strong> Object ID (not an application or client ID). Mappings only fill in the Object ID when you add an account: they never give anyone access, a role or HR team permissions. Rows left out of a later file are kept.</p>
    {coverage ? <p className="data-caption">{coverage.mapped} of {coverage.current_employees} current employees have an imported Entra identity.</p> : null}
    <div className="access-form">
      <label>Mapping file (CSV)<input className="clean-input" type="file" accept=".csv,text/csv" aria-label="Identity mapping file" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])} /></label>
    </div>
    <div className="access-actions">
      <button className="primary" disabled={busy} onClick={() => {
        if (!text) { setFeedback({ kind: "error", text: "Choose a CSV file first." }); return; }
        setPreview(null);
        run(async () => {
          const result: MappingPreview = await (await apiRequest("/admin/identity-mappings/preview", { method: "POST", ...json({ csv: text }) })).json();
          setPreview(result);
          return `Preview of ${fileName}: ${result.counts.add} to add, ${result.counts.change} to change, ${result.counts.unchanged} unchanged, ${result.counts.error} with errors. Nothing is saved yet.`;
        }, setFeedback);
      }}>Preview mappings</button>
      {preview ? <button className="primary" disabled={busy || !preview.can_confirm} title={preview.can_confirm ? undefined : preview.counts.error ? "Fix the rows with errors and preview again" : "Nothing to change"} onClick={() => run(async () => {
        await apiRequest("/admin/identity-mappings/commit", { method: "POST", ...json({ csv: text, sha256: preview.sha256 }) });
        setPreview(null); void loadCoverage();
        return `Saved: ${preview.counts.add} added and ${preview.counts.change} changed. No access, roles or HR teams were changed.`;
      }, setFeedback)}>Confirm import</button> : null}
    </div>
    <FeedbackLine feedback={feedback} />
    {shown.length ? <table aria-label="Identity mapping preview"><thead><tr><th>Row</th><th>Employee</th><th>Entra Object ID</th><th>Result</th></tr></thead><tbody>
      {shown.map((r) => <tr key={r.row} className={r.status === "error" ? "mapping-error" : undefined}>
        <td>{r.row}</td><td>{r.employee_name ? `${r.employee_name} · ` : ""}{r.employee_id || "—"}</td><td>{r.object_id}</td>
        <td>{r.status === "error" ? r.error : r.status === "change" ? `Change (was ${r.previous_object_id})` : "Add"}</td>
      </tr>)}
    </tbody></table> : null}
    {changes.length > shown.length ? <p className="data-caption">Showing the first {shown.length} rows; errors are listed first.</p> : null}
  </section>;
}

/** Every proxy assignment in one condensed, collapsible table; change permission or remove without leaving Accounts. */
export function ProxyAssignments({ accounts, busy, run }: { accounts: Account[]; busy: boolean; run: Run }) {
  const [feedback, setFeedback] = useState<Feedback>(null);
  const assignments = accounts.filter((a) => a.active).flatMap((a) => a.grants.map((g) => ({ account: a, grant: g })));
  const grantPath = (userId: string) => `/admin/users/${encodeURIComponent(userId)}/teams`;
  return <details className="proxy-assignments" aria-label="Proxy assignments">
    <summary>All proxy assignments ({assignments.length})</summary>
    <p className="data-caption">Add proxies from an account's Edit view. HR partners and managers always sign in and are audited as themselves; view-only proxies cannot change ratings, rationale or review eligibility.</p>
    <FeedbackLine feedback={feedback} />
    {assignments.length ? <table className="compact-table" aria-label="Proxy assignment list"><thead><tr><th>Person</th><th>Manager's team</th><th>Permission</th><th /></tr></thead><tbody>
      {assignments.map(({ account, grant }) => <tr key={`${account.id}:${grant.manager_employee_id}`}>
        <td>{accountName(account)} <small>{ROLE_LABELS[account.role]}</small></td>
        <td>{grant.manager_name || grant.manager_employee_id}{grant.manager_current ? "" : " (no longer current)"}</td>
        <td><select className="clean-input" aria-label={`Permission for ${accountName(account)} on ${grant.manager_name || grant.manager_employee_id}`} value={grant.can_calibrate ? "edit" : "view"} disabled={busy}
          onChange={(e) => { const edit = e.target.value === "edit"; run(async () => {
            await apiRequest(grantPath(account.id), { method: "PUT", ...json({ manager_employee_id: grant.manager_employee_id, can_calibrate: edit }) });
            return `Saved: permission changed to ${edit ? "view and calibrate" : "view only"}.`;
          }, setFeedback); }}>
          <option value="view">View only</option><option value="edit">View and calibrate</option>
        </select></td>
        <td><button className="ghost" disabled={busy} onClick={() => run(async () => {
          await apiRequest(`${grantPath(account.id)}/${encodeURIComponent(grant.manager_employee_id)}`, { method: "DELETE" });
          return "Proxy removed and saved.";
        }, setFeedback)}>Remove</button></td>
      </tr>)}
    </tbody></table> : <p>No proxy assignments yet.</p>}
  </details>;
}

/** A simple modal dialog: Escape and the close button dismiss it; focus moves into it when it opens. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <div className="overlay" onClick={onClose}>
    <div ref={ref} className="modal access-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button className="icon-btn access-dialog-close" aria-label="Close" onClick={onClose}>✕</button>
      {children}
    </div>
  </div>;
}

export function CompanyAccess() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tenantId, setTenantId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  async function refresh() {
    setAccounts(await (await apiRequest("/admin/users")).json());
    setLoaded(true);
  }
  useEffect(() => {
    void refresh().catch((e: Error) => setLoadError(e.message));
    // The tenant is public sign-in configuration; invitations must belong to it.
    fetch("/api/auth/config", { cache: "no-store" }).then((r) => r.ok ? r.json() : {}).then((c: { tenant_id?: string }) => setTenantId(c.tenant_id || "")).catch(() => undefined);
  }, []);
  const run: Run = (action, report) => {
    setBusy(true); report(null);
    // Success is only reported once the server has saved it and the list has been re-read.
    void action().then(async (text) => { await refresh(); report({ kind: "success", text }); })
      .catch((e: Error) => report({ kind: "error", text: `Not saved: ${e.message}` }))
      .finally(() => setBusy(false));
  };
  return <>
    {loadError ? <p role="alert" className="form-notice error">{loadError}</p> : null}
    <section className="card access-settings" aria-label="Accounts">
      <div className="access-heading">
        <h2>Accounts</h2>
        <div className="access-heading-actions">
          <button className="ghost" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>{adding ? "Close add account" : "+ Add account"}</button>
          <button className="ghost" onClick={() => setImporting(true)}>Import identity mappings</button>
        </div>
      </div>
      <p>Assign administrator, HR partner and proxy permissions here. People sign in with Microsoft; managers see everyone below them and never their own record. HR partners see only the manager teams granted to them. A view-only proxy cannot change ratings.</p>
      {adding ? <AddAccount tenantId={tenantId} busy={busy} run={run} /> : null}
      {loaded ? <AccountList accounts={accounts} busy={busy} run={run} /> : null}
      {!loaded && !loadError ? <p>Loading accounts…</p> : null}
      {loaded ? <ProxyAssignments accounts={accounts} busy={busy} run={run} /> : null}
    </section>
    {importing ? <Dialog title="Import identity mappings" onClose={() => setImporting(false)}><IdentityMappingImport busy={busy} run={run} /></Dialog> : null}
  </>;
}
