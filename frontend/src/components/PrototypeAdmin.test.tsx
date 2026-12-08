import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PrototypeAdmin } from "./PrototypeAdmin";

let activity:Record<string,unknown>[]=[];
let calls: { path: string; options?: RequestInit }[];
vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  calls.push({ path, options });
  if (path === "/prototype/audit") return new Response(JSON.stringify(activity));
  if (path === "/prototype/grants") return new Response("[]");
  if (path === "/prototype/profiles") return new Response("[]");
  if (path === "/imports") return new Response("[]");
  if (path === "/imports/data") return new Response(JSON.stringify({ cycles: [], active_cycle_id: null, comparison_cycle_id: null }));
  if (path === "/review-cycles") return new Response(JSON.stringify({ cycles: [], active_cycle_id: null, revision: 0 }));
  if (path === "/imports/organisation") return new Response(JSON.stringify({ employee_count: 10, active_cycle_id: null, people: [] }));
  if (path.startsWith("/prototype/cycle-samples/")) return new Response("test csv");
  if (path === "/teams") return new Response(JSON.stringify([{ employee_id: "DEMO-MEM", name: "Blake Example" }]));
  if (path === "/import-runs/preview") return new Response(JSON.stringify({
    id: "batch", status: "rejected", valid: false, current_year: "2026", comparison_year: null,
    workforce_uploaded: true, pdp_uploaded: false, population: { incoming: 10, new: 0, absent_from_workforce: 0 },
    years: [{year: "2026", role: "current", validation: { counts: {}, issues: [{ severity: "error", code: "hierarchy_cycle", count: 1 }] },
      provenance: { workforce: { sheet: null }, pdp: { sheet: null }, position_resolutions: [] } }],
  }));
  if (path === "/admin/users/demo-hr-partner/teams") return new Response("{}");
  throw new Error(`Unexpected path ${path}`);
} }));
let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  calls = [];activity=[];
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<PrototypeAdmin onClose={() => {}} />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(label));
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}

it("shows validation errors and prevents loading a rejected extract", async () => {
  expect(container.textContent).not.toContain("Previous CSV format");
  const input = container.querySelector('[aria-label="Extract file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["fixture"], "workforce.csv")] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await act(async () => { [...container.querySelectorAll("button")].find(b => b.textContent === "Review upload")!.click(); await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(container.textContent).toContain("Review needed");
  expect(container.textContent).toContain("Reporting links contain a cycle");
  const commit = [...container.querySelectorAll("button")].find(b => b.textContent === "Load shared data")!;
  expect(commit.disabled).toBe(true);
  await act(async () => commit.click());
  expect(calls.some(call => call.path.endsWith("/commit"))).toBe(false);
});

it("submits explicit view-only HR permissions under the HR partner identity", async () => {
  await click("Access");
  const select = container.querySelector<HTMLSelectElement>('[aria-label="HR permission"]')!;
  await act(async () => { select.value = "view"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Save team grant");
  const grant = calls.find((call) => call.path === "/admin/users/demo-hr-partner/teams")!;
  expect(grant.options?.method).toBe("PUT");
  expect(JSON.parse(String(grant.options?.body))).toEqual({ manager_employee_id: "DEMO-MEM", can_calibrate: false });
});

it("opens the loaded extract viewer from Configure", async () => {
  await click("View data");
  expect(container.textContent).toContain("No extracts loaded yet");
  expect(container.querySelector('[aria-label="Extract loader"]')).toBeNull();
});

it('opens activity details from a row and closes with Escape',async()=>{
 activity=[{actor:'Manager A',action:'calibration_changed',target:'EMP-1',created_at:'2026-11-03T10:00:00Z',detail:{previous_rating:5,new_rating:3,rationale:'Reviewed against role expectations'}}];
 await click('Activity');
 const row=container.querySelector<HTMLElement>('.activity-row')!;
 expect(row).not.toBeNull();row.focus();
 await act(async()=>row.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 const dialog=container.querySelector('[role="dialog"]')!;
 expect(dialog.textContent).toContain('Previous rating5');expect(dialog.textContent).toContain('New rating3');expect(dialog.textContent).toContain('Reviewed against role expectations');
 await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(container.querySelector('[role="dialog"]')).toBeNull();expect(document.activeElement).toBe(row);
});

it('explains an earlier reason selection without exposing internal keys',async()=>{
 activity=[{actor:'Daniel',action:'rationale_reason',target:'005044',target_label:'Beyonce Knowles 02',created_at:'2026-11-03T10:00:00Z',detail:{employee:'Beyonce Knowles 02',review_year:'2026',cycle_id:'internal-cycle-key',reason:'Too much emphasis on one event or period'}}];
 await click('Activity');await act(async()=>container.querySelector<HTMLElement>('.activity-row')!.click());
 const dialog=container.querySelector('[role="dialog"]')!;
 expect(dialog.textContent).toContain('Daniel selected a calibration reason for Beyonce Knowles 02 for 2026');
 expect(dialog.textContent).not.toContain('internal-cycle-key');expect(dialog.textContent).not.toContain('Cycle id');expect(dialog.textContent).not.toContain('Reference');
});

it('searches, filters and sorts the activity list',async()=>{
 activity=[{actor:'Zoe',action:'calibration_changed',target:'A',target_label:'Alex',created_at:'2026-11-03T10:00:00Z'},{actor:'Amy',action:'rationale_updated',target:'B',target_label:'Blair',created_at:'2026-11-03T11:00:00Z'}];
 await click('Activity');
 const rows=()=>[...container.querySelectorAll('.activity-row')];
 expect(rows()).toHaveLength(2);
 await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Sort by Account"]')!.click());
 expect(rows()[0].textContent).toContain('Amy');
 await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Filter Action"]')!.click());
 await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(o=>o.textContent==='Rating changed')!.click());
 expect(rows()).toHaveLength(1);expect(rows()[0].textContent).toContain('Zoe');
 const search=container.querySelector<HTMLInputElement>('[aria-label="Search activity"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'Blair');search.dispatchEvent(new Event('input',{bubbles:true}))});
 expect(rows()).toHaveLength(0);
 await click('Clear filters');expect(rows()).toHaveLength(2);
});
