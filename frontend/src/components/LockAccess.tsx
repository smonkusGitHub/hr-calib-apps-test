import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../api";

/** One person in the eligible population (GET /api/admin/calibration-locks). */
export type LockRow = {
  employee_id: string; employee_name: string | null; department: string | null;
  account_id: string | null; account_role: "manager" | "hr_partner" | "administrator" | null; account_active: boolean | null;
  signed_in_before: boolean; mapped: boolean; calibration_locked: boolean; lockable: boolean; reason: string | null;
};
export type LockSummary = { eligible: number; lockable: number; locked: number; managers_to_lock: number; managers_locked: number; not_managers: number; ineligible: number };
type LockPage = { total: number; offset: number; limit: number; rows: LockRow[]; summary: LockSummary };
type BulkResult = { counts: { locked: number; unlocked: number; unchanged: number; failed: number };
  results: { employee_id: string; status: string; reason: string | null }[]; skipped_ineligible?: number; skipped_not_managers?: number };
type Feedback = { kind: "success" | "error"; text: string } | null;

export const LOCK_PAGE_SIZE = 50;
const json = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const who = (row: LockRow) => `${row.employee_name || "Unnamed employee"} (${row.employee_id})`;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const managers = (n: number) => `${n} ${n === 1 ? "manager" : "managers"}`;

function status(row: LockRow): string {
  if (row.reason) return row.reason;
  const parts = [row.account_role === "hr_partner" ? "HR partner" : "Manager"];
  if (!row.account_id) parts.push("not signed in yet");
  else if (row.account_active === false) parts.push("account deactivated");
  return parts.join(" · ");
}

function bulkMessage(result: BulkResult, names: Map<string, string>): Feedback {
  const { locked, unlocked, unchanged, failed } = result.counts;
  const done = [locked ? `${people(locked)} locked` : "",
    unlocked ? `${people(unlocked)} unlocked` : "",
    unchanged ? `${unchanged} already in that state` : ""].filter(Boolean).join(", ") || "No changes";
  const failures = result.results.filter((r) => r.status === "failed")
    .map((r) => `${names.get(r.employee_id) || r.employee_id}: ${r.reason || "not changed"}`);
  const skipped = (result.skipped_ineligible ? ` ${result.skipped_ineligible} can't be locked (no identity mapping or administrator).` : "")
    + (result.skipped_not_managers ? ` ${result.skipped_not_managers} HR partner${result.skipped_not_managers === 1 ? " was" : "s were"} left unchanged.` : "");
  return failed ? { kind: "error", text: `${done}. ${failed} not changed — ${failures.join("; ")}.${skipped}` }
    : { kind: "success", text: `${done}.${skipped}` };
}

/**
 * Configure -> Lock access. Administrators lock calibration for managers and HR partners: locked people keep
 * signing in, viewing, filtering, exporting and saved-view settings, but cannot change ratings, rationale,
 * reasons, eligibility or reverts. The server enforces every rule; this screen only reflects saved state.
 */
export function LockAccess() {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<LockPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [confirmAll, setConfirmAll] = useState<LockSummary | null>(null);
  const [reload, setReload] = useState(0);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const params = new URLSearchParams({ q: query, offset: String(offset), limit: String(LOCK_PAGE_SIZE) });
    apiRequest(`/admin/calibration-locks?${params}`, { signal: controller.signal })
      .then((r) => r.json()).then((data: LockPage) => { if (!controller.signal.aborted) { setPage(data); setLoadError(null); } })
      .catch((e: Error) => { if (!controller.signal.aborted) setLoadError(e.message); });
    return () => controller.abort();
  }, [query, offset, reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const replaceRow = (row: LockRow) => setPage((p) => p && { ...p, rows: p.rows.map((r) => r.employee_id === row.employee_id ? row : r) });

  async function toggle(row: LockRow, locked: boolean) {
    setFeedback(null);
    setSaving((s) => new Set(s).add(row.employee_id));
    replaceRow({ ...row, calibration_locked: locked });   // shown immediately, restored if the save fails
    try {
      const response = await apiRequest(`/admin/calibration-locks/${encodeURIComponent(row.employee_id)}`, { method: "PUT", ...json({ locked }) });
      const result: { status: string; row: LockRow } = await response.json();
      replaceRow(result.row);
      setFeedback({ kind: "success", text: `${who(row)} ${result.row.calibration_locked ? "is locked: view-only for calibration" : "is unlocked"}.` });
      refresh();
    } catch (e) {
      replaceRow(row);
      setFeedback({ kind: "error", text: `${who(row)} was not changed: ${(e as Error).message}` });
    } finally {
      setSaving((s) => { const next = new Set(s); next.delete(row.employee_id); return next; });
    }
  }

  async function bulk(locked: boolean) {
    if (!selected.size) return;
    setBulkBusy(true); setFeedback(null);
    try {
      const response = await apiRequest("/admin/calibration-locks/bulk", { method: "POST", ...json({ employee_ids: [...selected.keys()], locked }) });
      const result: BulkResult = await response.json();
      setFeedback(bulkMessage(result, selected));
      setSelected(new Map(result.results.filter((r) => r.status === "failed").map((r) => [r.employee_id, selected.get(r.employee_id) || r.employee_id])));
    } catch (e) { setFeedback({ kind: "error", text: `Nothing was changed: ${(e as Error).message}` }); }
    finally { setBulkBusy(false); refresh(); }
  }

  async function openLockAll() {
    setFeedback(null);
    try {
      const response = await apiRequest(`/admin/calibration-locks?limit=1`);
      const data: LockPage = await response.json();
      setConfirmAll(data.summary);
    } catch (e) { setFeedback({ kind: "error", text: (e as Error).message }); }
  }

  async function lockAll(expected: number) {
    setBulkBusy(true); setFeedback(null);
    try {
      const response = await apiRequest("/admin/calibration-locks/lock-all", { method: "POST", ...json({ expected_to_lock: expected }) });
      setFeedback(bulkMessage(await response.json(), new Map()));
      setConfirmAll(null);
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
      setConfirmAll(null);
    } finally { setBulkBusy(false); refresh(); }
  }

  function choose(row: LockRow, on: boolean) {
    setSelected((current) => { const next = new Map(current); if (on) next.set(row.employee_id, who(row)); else next.delete(row.employee_id); return next; });
  }

  const rows = page?.rows ?? [];
  const lockableOnPage = rows.filter((r) => r.lockable);
  const allOnPage = lockableOnPage.length > 0 && lockableOnPage.every((r) => selected.has(r.employee_id));
  const summary = page?.summary;
  const busy = bulkBusy || saving.size > 0;

  return <section className="card access-settings lock-access" aria-label="Lock access">
    <h2>Lock access</h2>
    <p className="data-caption">Manager access is automatic for current managers with an Entra identity mapping. A lock makes calibration view-only for that person: they can still sign in, view, filter, export and adjust saved-view settings, but can't change ratings, rationale, reasons or review eligibility through their team, proxies or saved views. Unlocking removes only this lock.</p>
    {summary ? <p className="lock-summary" data-testid="lock-summary">{summary.eligible} eligible · {summary.locked} locked · {summary.ineligible} can't be locked</p> : null}

    <div className="lock-toolbar">
      <label>Search managers<input className="clean-input" type="search" aria-label="Search managers by name or employee ID" placeholder="Name or employee ID"
        value={query} onChange={(e) => { setQuery(e.target.value); setOffset(0); }} /></label>
      <span role="status" className="lock-selected-count">{selected.size} selected</span>
      <button className="ghost" disabled={busy || !selected.size} onClick={() => void bulk(true)}>Lock selected</button>
      <button className="ghost" disabled={busy || !selected.size} onClick={() => void bulk(false)}>Unlock selected</button>
      {selected.size ? <button className="ghost" disabled={busy} onClick={() => setSelected(new Map())}>Clear selection</button> : null}
      <button className="primary" disabled={busy} onClick={() => void openLockAll()}>Lock all managers…</button>
    </div>

    {confirmAll ? <div className="lock-confirm" role="alertdialog" aria-label="Confirm Lock all managers">
      <p><strong>Lock calibration for {managers(confirmAll.managers_to_lock)} across the whole organisation?</strong></p>
      <p>This covers every eligible Manager-role person in Lock access, not just this page or search. {managers(confirmAll.managers_locked)} already locked stay locked. HR partners ({confirmAll.not_managers}) and administrators are left unchanged; lock HR partners individually or by selection. {confirmAll.ineligible} can't be locked (no identity mapping or administrator). Managers added later are not locked automatically.</p>
      <button className="primary" disabled={bulkBusy || !confirmAll.managers_to_lock} onClick={() => void lockAll(confirmAll.managers_to_lock)}>{bulkBusy ? "Locking…" : `Lock ${managers(confirmAll.managers_to_lock)}`}</button>
      <button className="ghost" disabled={bulkBusy} onClick={() => setConfirmAll(null)}>Cancel</button>
    </div> : null}

    {feedback ? <p role={feedback.kind === "error" ? "alert" : "status"} className={`form-notice ${feedback.kind}`}>{feedback.text}</p> : null}
    {loadError ? <p role="alert" className="form-notice error">{loadError}</p> : null}
    {bulkBusy ? <p role="status">Saving…</p> : null}

    {page && !rows.length ? <p className="data-caption">{query ? "No eligible managers match this search." : "No eligible managers yet."}</p> : null}
    {rows.length ? <table className="compact-table" aria-label="Lock access list"><thead><tr>
      <th><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} disabled={busy || !lockableOnPage.length}
        onChange={(e) => lockableOnPage.forEach((r) => choose(r, e.target.checked))} /></th>
      <th>Manager</th><th>Employee ID</th><th>Calibration locked</th><th>Status</th>
    </tr></thead><tbody>
      {rows.map((row) => <tr key={row.employee_id} data-testid={`lock-row-${row.employee_id}`}>
        <td><input type="checkbox" aria-label={`Select ${who(row)}`} checked={selected.has(row.employee_id)} disabled={busy || !row.lockable}
          onChange={(e) => choose(row, e.target.checked)} /></td>
        <td>{row.employee_name || "Unnamed employee"}</td>
        <td>{row.employee_id}</td>
        <td><label className="lock-toggle"><input type="checkbox" aria-label={`Calibration locked: ${who(row)}`} checked={row.calibration_locked}
          disabled={bulkBusy || saving.has(row.employee_id) || !row.lockable} onChange={(e) => void toggle(row, e.target.checked)} />
          {saving.has(row.employee_id) ? <span role="status">Saving…</span> : null}</label></td>
        <td className={row.reason ? "muted" : undefined}>{status(row)}</td>
      </tr>)}
    </tbody></table> : null}

    {page && page.total > LOCK_PAGE_SIZE ? <div className="lock-pages">
      <button className="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LOCK_PAGE_SIZE))}>Previous</button>
      <span>{offset + 1}–{Math.min(offset + LOCK_PAGE_SIZE, page.total)} of {page.total}</span>
      <button className="ghost" disabled={offset + LOCK_PAGE_SIZE >= page.total} onClick={() => setOffset(offset + LOCK_PAGE_SIZE)}>Next</button>
    </div> : null}
  </section>;
}
