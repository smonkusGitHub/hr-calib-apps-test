import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOCK_PAGE_SIZE, LockAccess, type LockRow } from "./LockAccess";

// Fictional eligible population: 120 managers. Every tenth has no identity mapping (lockable only if they already
// have an account, every third); 800005 is an administrator; accounts at multiples of 21 are HR partners.
// So 9 cannot be locked and 111 can, of whom 106 hold the Manager role.
type Call = { path: string; method: string; body: unknown };
let calls: Call[];
let failPut: string | null;
let rows: LockRow[];
const NO_MAPPING = "No Entra identity mapping. Import one in Configure → Access → Identity mappings, then lock this manager.";

function person(i: number): LockRow {
  const id = `8${String(i).padStart(5, "0")}`;
  const admin = i === 5;
  const mapped = i % 10 !== 0;
  return { employee_id: id, employee_name: `Manager${String(i).padStart(4, "0")} Fictional`, department: "Finance",
    account_id: admin ? "admin-1" : i % 3 === 0 ? `acct-${i}` : null,
    account_role: admin ? "administrator" : i % 3 === 0 ? (i % 7 === 0 ? "hr_partner" : "manager") : null,   // 800021, 800042, ... are HR partners
    account_active: admin || i % 3 === 0 ? true : null, signed_in_before: admin || i % 3 === 0, mapped,
    calibration_locked: false, lockable: !admin && (mapped || i % 3 === 0),
    reason: admin ? "Administrators can't be locked." : mapped || i % 3 === 0 ? null : NO_MAPPING };
}
const isManagerRole = (r: LockRow) => r.account_role === null || r.account_role === "manager";
const summary = () => {
  const lockable = rows.filter((r) => r.lockable);
  const managerRows = lockable.filter(isManagerRole);
  return { eligible: rows.length, lockable: lockable.length, locked: rows.filter((r) => r.calibration_locked).length,
    managers_to_lock: managerRows.filter((r) => !r.calibration_locked).length, managers_locked: managerRows.filter((r) => r.calibration_locked).length,
    not_managers: lockable.length - managerRows.length, ineligible: rows.length - lockable.length };
};
function setLock(ids: string[], locked: boolean) {
  return ids.map((id) => {
    const row = rows.find((r) => r.employee_id === id);
    if (!row || !row.lockable) return { employee_id: id, status: "failed", reason: row?.reason ?? "Not in the eligible manager population" };
    if (row.calibration_locked === locked) return { employee_id: id, status: "unchanged", reason: null };
    rows = rows.map((r) => r.employee_id === id ? { ...r, calibration_locked: locked } : r);
    return { employee_id: id, status: locked ? "locked" : "unlocked", reason: null };
  });
}
const counted = (results: { status: string }[]) => Object.fromEntries(["locked", "unlocked", "unchanged", "failed"].map((k) => [k, results.filter((r) => r.status === k).length]));

vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  const method = options?.method ?? "GET";
  const body = options?.body ? JSON.parse(String(options.body)) : undefined;
  calls.push({ path, method, body });
  const url = new URL(path, "http://x");
  if (url.pathname === "/admin/calibration-locks" && method === "GET") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const offset = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 50);
    const matches = rows.filter((r) => `${r.employee_name} ${r.employee_id}`.toLowerCase().includes(q));
    return new Response(JSON.stringify({ total: matches.length, offset, limit, rows: matches.slice(offset, offset + limit), summary: summary() }));
  }
  if (url.pathname === "/admin/calibration-locks/bulk") {
    const results = setLock(body.employee_ids, body.locked);
    return new Response(JSON.stringify({ counts: counted(results), results }));
  }
  if (url.pathname === "/admin/calibration-locks/lock-all") {
    const current = summary();
    if (body.expected_to_lock !== current.managers_to_lock) throw new Error(`The manager list changed: ${current.managers_to_lock} would now be locked. Review and confirm again.`);
    const results = setLock(rows.filter((r) => r.lockable && isManagerRole(r) && !r.calibration_locked).map((r) => r.employee_id), true);
    return new Response(JSON.stringify({ counts: counted(results), results, skipped_ineligible: current.ineligible, skipped_not_managers: current.not_managers }));
  }
  if (url.pathname.startsWith("/admin/calibration-locks/") && method === "PUT") {
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    if (failPut === id) throw new Error("Network unavailable");
    const [result] = setLock([id], body.locked);
    if (result.status === "failed") throw new Error(String(result.reason));
    return new Response(JSON.stringify({ status: result.status, row: rows.find((r) => r.employee_id === id) }));
  }
  return new Response("{}");
} }));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls = []; failPut = null;
  rows = Array.from({ length: 120 }, (_, i) => person(i + 1));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await new Promise((resolve) => setTimeout(resolve, 0)); });
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === text)!;
const box = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const lockBox = (i: number) => box(`Calibration locked: Manager${String(i).padStart(4, "0")} Fictional (8${String(i).padStart(5, "0")})`);
const selectBox = (i: number) => box(`Select Manager${String(i).padStart(4, "0")} Fictional (8${String(i).padStart(5, "0")})`);
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
async function render() { await act(async () => root.render(<LockAccess />)); await settle(); }
const click = async (element: HTMLElement) => { await act(async () => element.click()); await settle(); };

it("lists compact rows, explains missing mappings and administrators, and starts with nobody locked", async () => {
  await render();
  expect(container.querySelectorAll("tbody tr")).toHaveLength(LOCK_PAGE_SIZE);
  expect(container.querySelector('[data-testid="lock-summary"]')!.textContent).toBe("120 eligible · 0 locked · 9 can't be locked");
  expect(lockBox(1).checked).toBe(false);
  expect(lockBox(1).disabled).toBe(false);
  expect(container.querySelector('[data-testid="lock-row-800001"]')!.textContent).toContain("not signed in yet");
  expect(lockBox(10).disabled).toBe(true);
  expect(container.querySelector('[data-testid="lock-row-800010"]')!.textContent).toContain("No Entra identity mapping");
  expect(lockBox(5).disabled).toBe(true);
  expect(container.querySelector('[data-testid="lock-row-800005"]')!.textContent).toContain("Administrators can't be locked.");
  expect(calls.every((c) => c.method === "GET")).toBe(true);   // listing never changes anything
});

it("searches the complete population on the server, beyond the first page", async () => {
  await render();
  await act(async () => type(box("Search managers by name or employee ID"), "800117"));
  await settle();
  expect(calls.at(-1)!.path).toContain("q=800117");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(lockBox(117)).toBeTruthy();
  await act(async () => type(box("Search managers by name or employee ID"), ""));
  await settle();
  await click(button("Next"));
  expect(container.textContent).toContain("51–100 of 120");
  expect(lockBox(51)).toBeTruthy();
});

it("saves a lock immediately and reports success; restores the box if saving fails", async () => {
  await render();
  await act(async () => lockBox(1).click());
  await settle();
  expect(calls.find((c) => c.method === "PUT")).toEqual({ path: "/admin/calibration-locks/800001", method: "PUT", body: { locked: true } });
  expect(lockBox(1).checked).toBe(true);
  expect(container.querySelector('[role="status"].form-notice')!.textContent).toContain("is locked: view-only for calibration");
  failPut = "800002";
  await act(async () => lockBox(2).click());
  await settle();
  expect(lockBox(2).checked).toBe(false);
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("Manager0002 Fictional (800002) was not changed: Network unavailable");
  // Unchecking removes the lock.
  await act(async () => lockBox(1).click());
  await settle();
  expect(lockBox(1).checked).toBe(false);
  expect(rows[0].calibration_locked).toBe(false);
});

it("selecting rows never changes permissions; Lock selected reports actual outcomes across pages", async () => {
  await render();
  await act(async () => { selectBox(1).click(); selectBox(3).click(); });
  expect(container.textContent).toContain("2 selected");
  expect(calls.some((c) => c.method !== "GET")).toBe(false);
  expect(lockBox(1).checked).toBe(false);
  await click(button("Next"));
  await act(async () => selectBox(60).click());
  expect(container.textContent).toContain("3 selected");
  await click(button("Lock selected"));
  expect(calls.find((c) => c.path.endsWith("/bulk"))!.body).toEqual({ employee_ids: ["800001", "800003", "800060"], locked: true });
  expect(container.querySelector('[role="status"].form-notice')!.textContent).toBe("3 people locked.");
  expect(container.textContent).toContain("0 selected");
  expect(container.querySelector('[data-testid="lock-summary"]')!.textContent).toContain("3 locked");
  await act(async () => { selectBox(60).click(); });
  await click(button("Unlock selected"));
  expect(container.querySelector('[role="status"].form-notice')!.textContent).toBe("1 person unlocked.");
});

it("Lock all managers states its scope and count, asks for confirmation, covers every page and leaves HR partners unchanged", async () => {
  await render();
  rows = rows.map((r) => r.employee_id === "800042" ? { ...r, calibration_locked: true } : r);   // an HR partner locked individually
  await click(button("Lock all managers…"));
  const dialog = container.querySelector('[role="alertdialog"]')!;
  // 111 lockable: 5 HR partner accounts (800021, 042, 063, 084, 105) and 106 Manager-role people.
  expect(dialog.textContent).toContain("Lock calibration for 106 managers across the whole organisation?");
  expect(dialog.textContent).toContain("not just this page or search");
  expect(dialog.textContent).toContain("HR partners (5) and administrators are left unchanged");
  expect(dialog.textContent).toContain("9 can't be locked");
  expect(dialog.textContent).toContain("Managers added later are not locked automatically.");
  expect(calls.some((c) => c.method === "POST")).toBe(false);   // nothing happens before confirmation
  await click(button("Lock 106 managers"));
  expect(calls.find((c) => c.path.endsWith("/lock-all"))!.body).toEqual({ expected_to_lock: 106 });
  expect(container.querySelector('[role="status"].form-notice')!.textContent)
    .toBe("106 people locked. 9 can't be locked (no identity mapping or administrator). 5 HR partners were left unchanged.");
  const hr = rows.filter((r) => r.account_role === "hr_partner");
  expect(hr.map((r) => [r.employee_id, r.calibration_locked])).toEqual([["800021", false], ["800042", true], ["800063", false], ["800084", false], ["800105", false]]);
  expect(rows.find((r) => r.employee_id === "800110")!.calibration_locked).toBe(false);   // unmapped, on the last page
  expect(rows.find((r) => r.employee_id === "800119")!.calibration_locked).toBe(true);
  // HR partners can still be locked by an explicit selection.
  await act(async () => selectBox(21).click());
  await click(button("Lock selected"));
  expect(rows.find((r) => r.employee_id === "800021")!.calibration_locked).toBe(true);
});

it("Lock all reports a changed population instead of locking a different set", async () => {
  await render();
  await click(button("Lock all managers…"));
  rows = rows.map((r) => r.employee_id === "800001" ? { ...r, calibration_locked: true } : r);   // changed meanwhile
  await click(button("Lock 106 managers"));
  expect(container.querySelector('[role="alert"]')!.textContent).toContain("105 would now be locked");
  expect(rows.filter((r) => r.calibration_locked)).toHaveLength(1);
});
