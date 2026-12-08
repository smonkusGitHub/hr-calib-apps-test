import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyConfiguration } from "./CompanyConfiguration";
import { ownScopeExplanation } from "../scope";
import { DEFAULT_THEME } from "../theme";

let calls: { path: string; options?: RequestInit }[];
const accounts = [
  { id: "admin-1", object_id: "11111111-1111-1111-1111-111111111111", role: "administrator", active: true, employee_id: null, employee_name: null,
    employee_current: false, is_self: true, grants: [], scope: { status: "ok", employee_count: 12 } },
  { id: "hr-1", object_id: "22222222-2222-2222-2222-222222222222", role: "hr_partner", active: true, employee_id: "E9", employee_name: "Robin Example",
    employee_current: true, is_self: false, scope: { status: "ok", employee_count: 3 },
    grants: [{ manager_employee_id: "E2", manager_name: "Sam Example", manager_current: true, can_calibrate: false }] },
];
vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  calls.push({ path, options });
  if (path === "/admin/users" && !options?.method) return new Response(JSON.stringify(accounts));
  if (path === "/teams") return new Response(JSON.stringify([{ employee_id: "E2", name: "Sam Example", department: "Finance", employee_count: 3, reporting_levels: 1 }]));
  if (path.startsWith("/admin/people")) return new Response(JSON.stringify({ total: 0, people: [] }));
  if (path.startsWith("/admin/activity")) return new Response(JSON.stringify([{ actor: "Administrator", action: "update_account", target: "hr-1", target_label: "Robin Example", created_at: "2026-11-18T00:00:00Z", detail: {} }]));
  if (path === "/imports/data") return new Response(JSON.stringify({ cycles: [], active_cycle_id: null, comparison_cycle_id: null }));
  if (path === "/review-cycles") return new Response(JSON.stringify({ cycles: [], active_cycle_id: null, revision: 0 }));
  if (path === "/imports/organisation") return new Response(JSON.stringify({ employee_count: 0, active_cycle_id: null, people: [] }));
  if (path === "/settings/theme") return new Response(JSON.stringify({ revision: 0, colors: DEFAULT_THEME }));
  if (options?.method) return new Response("{}");
  return new Response("[]");
} }));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ tenant_id: "33333333-3333-3333-3333-333333333333" })));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const section = (label: string) => [...container.querySelectorAll<HTMLButtonElement>(".configuration-sections button")].find((b) => b.textContent?.startsWith(label));

it("shows Access, Theme & colours and Activity in the company Configure screen", async () => {
  await act(async () => root.render(<CompanyConfiguration onViewCalibration={() => undefined} />));
  const labels = [...container.querySelectorAll(".configuration-sections strong")].map((n) => n.textContent);
  expect(labels).toEqual(["Data", "View data", "Reviews", "Categories & bands", "Theme & colours", "Definitions", "Access", "Lock access", "Activity"]);
});

it("lists production accounts with view-only HR grants and deactivates through the admin API", async () => {
  await act(async () => root.render(<CompanyConfiguration onViewCalibration={() => undefined} />));
  await act(async () => section("Access")!.click());
  await flush();
  expect(container.textContent).toContain("Robin Example");
  expect(container.textContent).toContain("View only");
  expect(calls.some((c) => c.path.startsWith("/prototype"))).toBe(false);
  const self = container.querySelector('[aria-label="Account Administrator (no employee record)"]');
  // Your own account: Edit is available (to link your employee record) but Deactivate is not.
  const selfButtons = [...self!.querySelectorAll("button")];
  expect(selfButtons.find((b) => b.textContent === "Deactivate")!.disabled).toBe(true);
  expect(selfButtons.find((b) => b.textContent === "Edit")!.disabled).toBe(false);
  const hr = container.querySelector('[aria-label="Account Robin Example"]')!;
  await act(async () => [...hr.querySelectorAll("button")].find((b) => b.textContent === "Deactivate")!.click());
  await flush();
  const patch = calls.find((c) => c.options?.method === "PATCH");
  expect(patch?.path).toBe("/admin/users/hr-1");
  expect(JSON.parse(String(patch?.options?.body))).toEqual({ active: false });
});

it("loads Activity and Theme from production endpoints", async () => {
  await act(async () => root.render(<CompanyConfiguration onViewCalibration={() => undefined} />));
  await act(async () => section("Activity")!.click());
  await flush();
  expect(calls.some((c) => c.path.startsWith("/admin/activity"))).toBe(true);
  await act(async () => section("Theme")!.click());
  await flush();
  expect(calls.map((c) => c.path)).toContain("/settings/theme");
});

it("explains a missing mapping or grant without suggesting broader access", () => {
  expect(ownScopeExplanation("no_employee_mapping")).toMatch(/not linked to your employee record/);
  expect(ownScopeExplanation("no_team_grants")).toMatch(/does not grant access/);
  expect(ownScopeExplanation("ok")).toBeNull();
});
