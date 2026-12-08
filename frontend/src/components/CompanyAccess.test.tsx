import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyAccess } from "./CompanyAccess";

// Fictional accounts and people only.
type Call = { path: string; method: string; body: unknown };
let calls: Call[];
let failNext: { path: string; status: number; detail: string } | null;
let accounts: Record<string, unknown>[];
const people = Array.from({ length: 140 }, (_, i) => ({ employee_id: `9${String(i).padStart(5, "0")}`, name: `Person${String(i).padStart(4, "0")} Fictional`,
  department: "Finance", position_title: i % 7 === 0 ? "Team Lead" : "Analyst", has_reports: i % 7 === 0,
  // Even-numbered people have an imported Entra identity; odd-numbered people don't.
  entra_object_id: i % 2 === 0 ? `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}` : null }));
let mappingPreview: Record<string, unknown>;

vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  const method = options?.method ?? "GET";
  calls.push({ path, method, body: options?.body ? JSON.parse(String(options.body)) : undefined });
  if (failNext && path.startsWith(failNext.path) && method !== "GET") {
    const { detail } = failNext; failNext = null;
    throw new Error(detail);
  }
  if (path === "/admin/users" && method === "GET") return new Response(JSON.stringify(accounts));
  if (path.endsWith("/calibration-lock") && method === "PUT") {
    const id = decodeURIComponent(path.split("/")[3]);
    const { locked } = JSON.parse(String(options?.body));
    accounts = accounts.map((a) => a.id === id ? { ...a, calibration_locked: locked } : a);
    return new Response(JSON.stringify(accounts.find((a) => a.id === id)));
  }
  if (path.endsWith("/remove") && method === "POST") {
    const id = decodeURIComponent(path.split("/")[3]);
    const removed = accounts.find((a) => a.id === id);
    accounts = accounts.filter((a) => a.id !== id);
    return new Response(JSON.stringify({ id, regains_default_access: Boolean(removed?.regains_default_access_if_removed) }));
  }
  if (path.startsWith("/admin/people")) {
    const params = new URL(path, "http://x").searchParams;
    const words = (params.get("q") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const managersOnly = params.get("managers_only") === "true";
    const matches = people.filter((p) => (!managersOnly || p.has_reports) && words.every((w) => `${p.name} ${p.employee_id}`.toLowerCase().includes(w)));
    return new Response(JSON.stringify({ total: matches.length, people: matches.slice(0, Number(params.get("limit") ?? 25)) }));
  }
  if (path === "/admin/identity-mappings" && method === "GET") return new Response(JSON.stringify({ current_employees: 649, mapped: 512 }));
  if (path === "/admin/identity-mappings/preview") return new Response(JSON.stringify(mappingPreview));
  return new Response("{}");
} }));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls = []; failNext = null;
  accounts = [
    { id: "admin-1", object_id: "11111111-1111-1111-1111-111111111111", role: "administrator", active: true, employee_id: null, employee_name: null,
      employee_current: false, is_self: true, grants: [], scope: { status: "ok", employee_count: 649 } },
    { id: "hr-1", object_id: "22222222-2222-2222-2222-222222222222", role: "hr_partner", active: true, employee_id: "900001", employee_name: "Robin Example",
      employee_current: true, is_self: false, scope: { status: "ok", employee_count: 3 },
      grants: [{ manager_employee_id: "900007", manager_name: "Person0007 Fictional", manager_current: true, can_calibrate: false }] },
  ];
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ tenant_id: "33333333-3333-3333-3333-333333333333" })));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
const button = (scope: Element, text: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent === text)!;
const section = (label: string) => container.querySelector(`[aria-label="${label}"]`)!;
function type(input: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
async function render() { await act(async () => root.render(<CompanyAccess />)); await settle(); }
/** Add account is a compact action on the Accounts surface; the form opens on demand. */
async function openAdd() {
  await act(async () => button(section("Accounts"), "+ Add account").click());
  return section("Add an account");
}

it("searches the whole population and reports how many match, instead of a truncated dropdown", async () => {
  await render();
  const add = await openAdd();
  await act(async () => type(add.querySelector('[aria-label="Search employee record"]')!, "person"));
  await settle();
  expect(add.textContent).toContain("Showing 25 of 140 matches. Keep typing to narrow the list.");
  // Someone far down the list is found by typing their name or ID.
  await act(async () => type(add.querySelector('[aria-label="Search employee record"]')!, "900131"));
  await settle();
  const options = add.querySelectorAll('[role="option"] button');
  expect(options).toHaveLength(1);
  await act(async () => (options[0] as HTMLButtonElement).click());
  expect(add.textContent).toContain("Person0131 Fictional");
  expect(button(add, "Change")).toBeTruthy();
});

it("explains what is missing next to the button instead of silently doing nothing", async () => {
  await render();
  const add = await openAdd();
  expect(button(add, "Add account").disabled).toBe(false);
  await act(async () => button(add, "Add account").click());
  expect(add.querySelector('[role="alert"]')!.textContent).toContain("Entra Object ID");
  await act(async () => type(add.querySelector('[aria-label="Entra Object ID"]')!, "44444444-4444-4444-4444-444444444444"));
  await act(async () => button(add, "Add account").click());
  expect(add.querySelector('[role="alert"]')!.textContent).toContain("employee record");
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

it("saves a new account, re-reads the list, and confirms next to the button", async () => {
  await render();
  const add = await openAdd();
  await act(async () => type(add.querySelector('[aria-label="Entra Object ID"]')!, "44444444-4444-4444-4444-444444444444"));
  await act(async () => type(add.querySelector('[aria-label="Search employee record"]')!, "Person0015"));
  await settle();
  await act(async () => (add.querySelector('[role="option"] button') as HTMLButtonElement).click());
  const readsBefore = calls.filter((c) => c.path === "/admin/users" && c.method === "GET").length;
  await act(async () => button(add, "Add account").click());
  await settle();
  expect(calls.find((c) => c.method === "POST")).toMatchObject({ path: "/admin/users",
    body: { object_id: "44444444-4444-4444-4444-444444444444", role: "manager", employee_id: "900015", tenant_id: "33333333-3333-3333-3333-333333333333" } });
  expect(calls.filter((c) => c.path === "/admin/users" && c.method === "GET").length).toBe(readsBefore + 1);
  expect(add.querySelector('[role="status"]')!.textContent).toContain("Account added and saved");
});

it("shows the server's reason next to the button when a save is refused", async () => {
  await render();
  const add = await openAdd();
  await act(async () => type(add.querySelector('[aria-label="Entra Object ID"]')!, "44444444-4444-4444-4444-444444444444"));
  await act(async () => type(add.querySelector('[aria-label="New account role"]') as HTMLSelectElement, "administrator"));
  failNext = { path: "/admin/users", status: 409, detail: "Identity already has an invitation" };
  await act(async () => button(add, "Add account").click());
  await settle();
  expect(add.querySelector('[role="alert"]')!.textContent).toBe("Not saved: Identity already has an invitation");
});

it("links your own administrator account to your employee record", async () => {
  await render();
  const me = section("Account Administrator (no employee record)");
  await act(async () => button(me, "Edit").click());
  expect((me.querySelector('[aria-label="Role for Administrator (no employee record)"]') as HTMLSelectElement).disabled).toBe(true);
  await act(async () => type(me.querySelector('[aria-label="Search linked employee"]')!, "900042"));
  await settle();
  await act(async () => (me.querySelector('[role="option"] button') as HTMLButtonElement).click());
  await act(async () => button(me, "Save changes").click());
  await settle();
  expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ path: "/admin/users/admin-1", body: { employee_id: "900042" } });
  expect(me.querySelector('[role="status"]')!.textContent).toContain("Account changes saved");
});

it("assigns, changes and removes proxy teams from an account's edit view, view-only or with calibration", async () => {
  await render();
  const hr = section("Account Robin Example");
  await act(async () => button(hr.querySelector(".account-row-main")!, "Edit").click());
  const proxies = hr.querySelector('[aria-label="Proxies for Robin Example"]')!;
  // Existing assignment is listed with its permission.
  expect(proxies.querySelector('[aria-label="Proxy teams for Robin Example"]')!.textContent).toContain("Person0007 Fictional");
  await act(async () => button(proxies, "Add proxy").click());
  expect(hr.querySelector('[role="alert"]')!.textContent).toContain("Search for and choose the manager");
  await act(async () => type(proxies.querySelector('[aria-label="New proxy permission for Robin Example"]') as HTMLSelectElement, "edit"));
  await act(async () => type(proxies.querySelector('.employee-search input')!, "person"));
  await settle();
  // Manager search only offers people with reports.
  expect(proxies.textContent).toContain("20 matches.");
  await act(async () => (proxies.querySelector('[role="option"] button') as HTMLButtonElement).click());
  await act(async () => button(proxies, "Add proxy").click());
  await settle();
  expect(calls.find((c) => c.method === "PUT")).toMatchObject({ path: "/admin/users/hr-1/teams", body: { manager_employee_id: "900000", can_calibrate: true } });
  expect(hr.querySelector('[role="status"]')!.textContent).toContain("view and calibrate");
  // Change an existing assignment's permission in place, then remove it.
  calls = [];
  await act(async () => type(proxies.querySelector('[aria-label="Permission for Robin Example on Person0007 Fictional"]') as HTMLSelectElement, "edit"));
  await settle();
  expect(calls.find((c) => c.method === "PUT")).toMatchObject({ path: "/admin/users/hr-1/teams", body: { manager_employee_id: "900007", can_calibrate: true } });
  await act(async () => button(proxies, "Remove").click());
  await settle();
  expect(calls.find((c) => c.method === "DELETE")!.path).toBe("/admin/users/hr-1/teams/900007");
});

it("lists every proxy assignment in one condensed, collapsible table that keeps change and remove", async () => {
  await render();
  const all = section("Proxy assignments") as HTMLDetailsElement;
  expect(all.open).toBe(false);
  expect(all.querySelector("summary")!.textContent).toBe("All proxy assignments (1)");
  expect(all.querySelector('[aria-label="Proxy assignment list"]')!.textContent).toContain("Robin Example");
  await act(async () => type(all.querySelector('[aria-label="Permission for Robin Example on Person0007 Fictional"]') as HTMLSelectElement, "edit"));
  await settle();
  expect(calls.find((c) => c.method === "PUT")).toMatchObject({ path: "/admin/users/hr-1/teams", body: { manager_employee_id: "900007", can_calibrate: true } });
  await act(async () => button(all, "Remove").click());
  await settle();
  expect(calls.find((c) => c.method === "DELETE")!.path).toBe("/admin/users/hr-1/teams/900007");
});

it("fills in the Entra Object ID from the imported mapping, and explains when there isn't one", async () => {
  await render();
  const add = await openAdd();
  await act(async () => type(add.querySelector('[aria-label="Search employee record"]')!, "900014"));
  await settle();
  await act(async () => (add.querySelector('[role="option"] button') as HTMLButtonElement).click());
  expect((add.querySelector('[aria-label="Entra Object ID"]') as HTMLInputElement).value).toBe("aaaaaaaa-0000-4000-8000-000000000014");
  expect(add.textContent).toContain("filled in from the imported identity mappings");
  await act(async () => button(add, "Change").click());
  await act(async () => type(add.querySelector('[aria-label="Search employee record"]')!, "900015"));
  await settle();
  await act(async () => (add.querySelector('[role="option"] button') as HTMLButtonElement).click());
  expect(add.textContent).toContain("No Entra identity has been imported for Person0015 Fictional");
  // The role is never chosen for you.
  expect((add.querySelector('[aria-label="New account role"]') as HTMLSelectElement).value).toBe("manager");
});

it("previews an identity mapping file, blocks confirmation while rows have errors, then imports a clean file", async () => {
  await render();
  // Identity import opens in a dialog from the Accounts surface.
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => button(section("Accounts"), "Import identity mappings").click());
  const section_ = container.querySelector('[role="dialog"][aria-label="Import identity mappings"]')!;
  expect(section_.textContent).toContain("512 of 649 current employees have an imported Entra identity.");
  const input = section_.querySelector('[aria-label="Identity mapping file"]') as HTMLInputElement;
  const choose = async (body: string) => {
    const file = new File([body], "mappings.csv", { type: "text/csv" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
  };
  mappingPreview = { sha256: "a".repeat(64), rows: 2, counts: { add: 1, change: 0, unchanged: 0, error: 1 }, can_confirm: false, results: [
    { row: 2, employee_id: "900002", object_id: "aaaaaaaa-0000-4000-8000-000000000002", employee_name: "Person0002 Fictional", status: "add", previous_object_id: null, error: null },
    { row: 3, employee_id: "NOPE", object_id: "x", employee_name: null, status: "error", previous_object_id: null, error: "No employee with this ID" }] };
  await choose("Employee ID,Entra Object ID\n900002,aaaaaaaa-0000-4000-8000-000000000002\nNOPE,x\n");
  await act(async () => button(section_, "Preview mappings").click());
  await settle();
  expect(section_.querySelector('[role="status"]')!.textContent).toContain("1 to add, 0 to change, 0 unchanged, 1 with errors");
  const rows = [...section_.querySelectorAll('[aria-label="Identity mapping preview"] tbody tr')];
  expect(rows[0].textContent).toContain("No employee with this ID");      // errors listed first
  expect(button(section_, "Confirm import").disabled).toBe(true);
  expect(calls.some((c) => c.path === "/admin/identity-mappings/commit")).toBe(false);
  mappingPreview = { ...mappingPreview, sha256: "b".repeat(64), counts: { add: 1, change: 0, unchanged: 0, error: 0 }, can_confirm: true,
    results: [(mappingPreview.results as unknown[])[0]] };
  await choose("Employee ID,Entra Object ID\n900002,aaaaaaaa-0000-4000-8000-000000000002\n");
  await act(async () => button(section_, "Preview mappings").click());
  await settle();
  await act(async () => button(section_, "Confirm import").click());
  await settle();
  const commit = calls.find((c) => c.path === "/admin/identity-mappings/commit")!;
  expect(commit.body).toMatchObject({ sha256: "b".repeat(64) });
  expect(String((commit.body as { csv: string }).csv)).toContain("900002,aaaaaaaa-0000-4000-8000-000000000002");
  expect(section_.querySelector('[role="status"]')!.textContent).toContain("No access, roles or HR teams were changed");
});

it("lists accounts as compact rows with Access and Proxies counts, long details only in the edit view", async () => {
  accounts.push({ id: "mgr-off", object_id: "55555555-5555-5555-5555-555555555555", role: "manager", active: false, employee_id: "900003", employee_name: "Casey Inactive",
    employee_email: "casey.inactive@example.invalid", employee_current: true, is_self: false, grants: [], scope: { status: "inactive", employee_count: 0 } });
  accounts.push({ id: "mgr-auto", object_id: "66666666-6666-6666-6666-666666666666", role: "manager", active: true, employee_id: "900004", employee_name: "Dana Default",
    employee_email: null, employee_current: true, is_self: false, grants: [], proxy_count: 0, default_access: true, scope: { status: "ok", employee_count: 7 } });
  await render();
  const hr = section("Account Robin Example");
  const main = hr.querySelector(".account-row-main")!;
  // Name, role/status, Access (distinct visible records) and Proxies (explicitly assigned manager scopes).
  expect([...main.querySelectorAll(".account-cell")].map((c) => c.textContent)).toEqual(["Robin Example", "HR partner · Active", "Access 3", "Proxies 1"]);
  expect(button(main, "Edit")).toBeTruthy(); expect(button(main, "Deactivate")).toBeTruthy();
  // Entra Object ID, email and the long access description are not in the main rows.
  const list = section("Account list");
  expect(list.textContent).not.toContain("22222222-2222-2222-2222-222222222222");
  expect(list.textContent).not.toContain("casey.inactive@example.invalid");
  expect(list.textContent).not.toContain("authorised teams");
  // The edit view shows them.
  await act(async () => button(main, "Edit").click());
  expect(hr.querySelector(".account-edit")!.textContent).toContain("22222222-2222-2222-2222-222222222222");
  expect(hr.querySelector(".account-edit")!.textContent).toContain("900001");
  // Default-access accounts are labelled.
  expect(section("Account Dana Default").textContent).toContain("Default");
  // Inactive accounts say so, see nobody, and offer Reactivate.
  const off = section("Account Casey Inactive");
  expect(off.querySelector(".account-status")!.textContent).toBe("Inactive");
  expect([...off.querySelectorAll(".account-count")].map((c) => c.textContent)).toEqual(["Access 0", "Proxies 0"]);
  expect(button(off.querySelector(".account-row-main")!, "Reactivate")).toBeTruthy();
  // You cannot deactivate yourself or change your own role.
  const me = section("Account Administrator (no employee record)");
  expect(button(me, "Deactivate").disabled).toBe(true);
  expect(me.querySelector(".pill")!.textContent).toBe("You");
  await act(async () => button(me, "Edit").click());
  expect((me.querySelector('[aria-label="Role for Administrator (no employee record)"]') as HTMLSelectElement).disabled).toBe(true);
  // Administrators have no proxies to manage.
  expect(me.querySelector('[aria-label="Proxies for Administrator (no employee record)"]')).toBeNull();
});

it("searches the complete account list by name, employee ID or email with a match count and a no-matches message", async () => {
  // More accounts than any page size, to show the search covers the whole list the API returns.
  for (let i = 0; i < 120; i++) accounts.push({ id: `mgr-${i}`, object_id: `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`, role: "manager", active: true,
    employee_id: `8${String(i).padStart(5, "0")}`, employee_name: `Manager${String(i).padStart(3, "0")} Fictional`, employee_email: `manager${i}@example.invalid`,
    employee_current: true, is_self: false, grants: [], scope: { status: "ok", employee_count: 2 } });
  await render();
  const list = section("Accounts");
  const search = list.querySelector('[aria-label="Search accounts"]') as HTMLInputElement;
  const rows = () => [...list.querySelectorAll("li.account-row")].map((r) => r.getAttribute("aria-label"));
  expect(rows()).toHaveLength(122);
  expect(list.textContent).toContain("122 accounts.");
  await act(async () => type(search, "Manager119"));
  expect(rows()).toEqual(["Account Manager119 Fictional"]);
  expect(list.textContent).toContain('1 of 122 accounts match "Manager119".');
  await act(async () => type(search, "800118"));
  expect(rows()).toEqual(["Account Manager118 Fictional"]);
  await act(async () => type(search, "MANAGER0@EXAMPLE.invalid"));
  expect(rows()).toEqual(["Account Manager000 Fictional"]);
  await act(async () => type(search, "robin"));
  expect(rows()).toEqual(["Account Robin Example"]);
  await act(async () => type(search, "nobody-here"));
  expect(rows()).toHaveLength(0);
  expect(list.textContent).toContain('No accounts match "nobody-here".');
  await act(async () => type(search, ""));
  expect(rows()).toHaveLength(122);
});

it("removes only deactivated accounts after a typed confirmation and reports the result in the list", async () => {
  accounts.push({ id: "mgr-off", object_id: "55555555-5555-5555-5555-555555555555", role: "manager", active: false, employee_id: "900003", employee_name: "Casey Inactive",
    employee_current: false, is_self: false, grants: [], proxy_count: 0, regains_default_access_if_removed: false, scope: { status: "inactive", employee_count: 0 } });
  await render();
  // Active accounts (and your own) offer Deactivate, never Remove.
  expect(button(section("Account Robin Example"), "Remove")).toBeUndefined();
  expect(button(section("Account Administrator (no employee record)"), "Remove")).toBeUndefined();
  const off = section("Account Casey Inactive");
  await act(async () => button(off.querySelector(".account-row-main")!, "Remove").click());
  const panel = section("Remove Casey Inactive");
  expect(panel.textContent).toContain("Calibration history and the audit trail keep the recorded name");
  expect(panel.querySelector('[role="alert"]')).toBeNull();                       // no default-access warning for this person
  const confirm = button(panel, "Remove permanently");
  expect(confirm.disabled).toBe(true);
  const input = panel.querySelector<HTMLInputElement>('[aria-label="Type REMOVE to remove Casey Inactive"]')!;
  type(input, "remove");
  expect(confirm.disabled).toBe(true);                                           // exact text only
  type(input, "REMOVE");
  expect(confirm.disabled).toBe(false);
  await act(async () => confirm.click()); await settle();
  expect(calls).toContainEqual({ path: "/admin/users/mgr-off/remove", method: "POST", body: { confirmation: "REMOVE" } });
  expect(section("Account Casey Inactive")).toBeNull();
  expect(section("Account list").parentElement!.querySelector('[role="status"]')!.textContent).toBe("Casey Inactive: account record removed.");
});

it("warns before removing a record whose person would get default manager access again, and says so afterwards", async () => {
  accounts.push({ id: "mgr-default", object_id: "66666666-6666-6666-6666-666666666666", role: "manager", active: false, employee_id: "900004", employee_name: "Dana Default",
    employee_current: true, is_self: false, grants: [], proxy_count: 0, default_access: true, regains_default_access_if_removed: true, scope: { status: "inactive", employee_count: 0 } });
  await render();
  const row = section("Account Dana Default");
  await act(async () => button(row.querySelector(".account-row-main")!, "Remove").click());
  const panel = section("Remove Dana Default");
  expect(panel.querySelector('[role="alert"]')!.textContent).toContain("they will get a new default manager account");
  type(panel.querySelector<HTMLInputElement>("input")!, "REMOVE");
  await act(async () => button(panel, "Remove permanently").click()); await settle();
  expect(section("Account list").parentElement!.querySelector('[role="status"]')!.textContent)
    .toBe("Dana Default: account record removed. They will get a default manager account at their next sign-in.");
});

it("keeps the row and shows the server's reason when removal is refused", async () => {
  accounts.push({ id: "mgr-owner", object_id: "77777777-7777-7777-7777-777777777777", role: "manager", active: false, employee_id: "900005", employee_name: "Owen Owner",
    employee_current: true, is_self: false, grants: [], proxy_count: 0, scope: { status: "inactive", employee_count: 0 } });
  failNext = { path: "/admin/users/mgr-owner/remove", status: 409, detail: "This account owns 1 active saved view(s). Archive them before removing the account" };
  await render();
  await act(async () => button(section("Account Owen Owner").querySelector(".account-row-main")!, "Remove").click());
  const panel = section("Remove Owen Owner");
  type(panel.querySelector<HTMLInputElement>("input")!, "REMOVE");
  await act(async () => button(panel, "Remove permanently").click()); await settle();
  expect(section("Account Owen Owner")).not.toBeNull();
  expect(section("Account list").parentElement!.querySelector('[role="alert"]')!.textContent).toContain("Archive them before removing the account");
});

it("locks and unlocks calibration for managers and HR partners, separately from deactivation", async () => {
  accounts.push({ id: "mgr-1", object_id: "88888888-8888-8888-8888-888888888888", role: "manager", active: true, employee_id: "900008", employee_name: "Morgan Manager",
    employee_current: true, is_self: false, grants: [], proxy_count: 0, calibration_locked: false, scope: { status: "ok", employee_count: 5 } });
  await render();
  // Administrators have no lock control; managers and HR partners do.
  expect(button(section("Account Administrator (no employee record)"), "Lock calibration")).toBeUndefined();
  expect(button(section("Account Robin Example").querySelector(".account-row-main")!, "Lock calibration")).toBeTruthy();
  const row = () => section("Account Morgan Manager");
  await act(async () => button(row().querySelector(".account-row-main")!, "Lock calibration").click()); await settle();
  expect(calls).toContainEqual({ path: "/admin/users/mgr-1/calibration-lock", method: "PUT", body: { locked: true } });
  expect(row().querySelector(".pill.locked")!.textContent).toBe("Calibration locked");
  expect(row().querySelector(".account-status")!.textContent).toBe("Active");                // still active: not a deactivation
  expect(row().querySelector('[role="status"]')!.textContent).toContain("They can still view, filter and export");
  await act(async () => button(row().querySelector(".account-row-main")!, "Unlock calibration").click()); await settle();
  expect(calls).toContainEqual({ path: "/admin/users/mgr-1/calibration-lock", method: "PUT", body: { locked: false } });
  expect(row().querySelector(".pill.locked")).toBeNull();
});
