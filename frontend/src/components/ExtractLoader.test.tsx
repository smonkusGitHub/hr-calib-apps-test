import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExtractLoader } from "./ExtractLoader";

let mutations: string[];
let bodies: Record<string, unknown>[];
let cleared: boolean;
let stale: boolean;
let lockedYears: string[];
let previews: number;
vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  if (options?.method) { mutations.push(path); bodies.push(JSON.parse(String(options.body))); }
  if (path === "/admin/data/clear-calibrations/preview") { previews++; return new Response(JSON.stringify({ scope: "all_review_years", token: `clear-${previews}`, locked_review_years: lockedYears,
    counts: { records_restored: 12, ratings_restored: 10, rationales_cleared: 8, reasons_cleared: 5, review_flags_cleared: 1, review_years: 2 },
    kept: { "Review-exclusion decisions": 4, "Accounts (including calibration locks)": 9 } })); }
  if (path === "/admin/data/reset/preview") { previews++; return new Response(JSON.stringify({ token: `reset-${previews}`, records_to_delete: 2000,
    deletes: { "Employee records (including inactive)": 622, "PDP assessments (all review years)": 1214, "Review years": 2, "Saved views": 3 },
    kept: { "Sign-in accounts (roles, activation and calibration locks unchanged)": 9, "Employee-to-Entra identity mappings (reconnect on a later upload)": 512 } })); }
  if (path === "/admin/data/clear-calibrations") {
    if (stale) { stale = false; throw new Error("Data changed since the preview. Review the preview again before confirming."); }
    return new Response('{"status":"cleared"}');
  }
  if (path === "/admin/data/reset") { cleared = true; return new Response('{"status":"reset"}'); }
  if (path === "/review-cycles") return new Response(JSON.stringify({ cycles: cleared ? [] : [{ id: "loaded-2026", name: "2026" }], revision: 7 }));
  if (path === "/imports") return new Response("[]");
  if (path === "/imports/organisation") return new Response(JSON.stringify({ active_cycle_id: cleared ? null : "loaded-2026", employee_count: cleared ? 0 : 622, matched_pdp_count: 607, reporting_levels: 6, people: [] }));
  if (path === "/import-runs/preview" || path === "/import-runs/run-1/commit") return new Response(JSON.stringify({
    id: "run-1", status: path.endsWith("/commit") ? "committed" : "validated", valid: true,
    current_year: "2026", comparison_year: null, workforce_uploaded: true, pdp_uploaded: false,
    population: { incoming: 622, new: 0, absent_from_workforce: 0 }, years: [],
  }));
  throw new Error(`Unexpected path ${path}`);
} }));
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mutations = []; bodies = []; previews = 0; lockedYears = [];
  cleared = false; stale = false;
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});

it("keeps the shared uploader open after committing a file so the next extract can be selected", async () => {
  await act(async () => root.render(<ExtractLoader />));
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;
  await act(async () => button("Update extracts").click());
  const input = container.querySelector('[aria-label="Extract file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["fixture"], "Workforce.csv")] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await act(async () => { button("Review upload").click(); await new Promise(resolve => setTimeout(resolve, 40)); });
  await act(async () => button("Load shared data").click());
  expect(container.querySelector('[aria-label="Extract type"]')).not.toBeNull();
  expect(container.querySelectorAll('input[type="file"]')).toHaveLength(1);
  expect(container.textContent).toContain("Workforce extract loaded successfully");
  expect(mutations).toEqual(["/import-runs/preview", "/import-runs/run-1/commit"]);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("opens the committed active review without repeating an upload", async () => {
  const open = vi.fn();
  await act(async () => root.render(<ExtractLoader onViewCalibration={open} />));
  expect(container.textContent).toContain("2026 is ready for calibration");
  expect(container.textContent).toContain("622");
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === "View calibration")!;
  await act(async () => button.click());
  expect(open).toHaveBeenCalledWith("loaded-2026");
  expect(mutations).toEqual([]);
});

const type = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

it("shows administrators exactly what Reset deletes and keeps, requires RESET, and returns to fresh uploads", async () => {
  await act(async () => root.render(<ExtractLoader />));                     // company mode: no prototype switch needed
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;
  await act(async () => button("Reset data").click());
  const preview = container.querySelector('[aria-label="Records affected"]')!;
  expect(preview.textContent).toContain("2,000 stored records to delete");
  expect(preview.textContent).toContain("Employee records (including inactive): 622");
  expect(preview.textContent).toContain("Employee-to-Entra identity mappings (reconnect on a later upload): 512");
  expect(button("Confirm reset data").disabled).toBe(true);
  await act(async () => button("Keep data").click());
  expect(mutations).toEqual([]);
  await act(async () => button("Reset data").click());
  const input = container.querySelector('[aria-label="Reset confirmation"]') as HTMLInputElement;
  await type(input, "CLEAR");
  expect(button("Confirm reset data").disabled).toBe(true);                   // the word for Reset is RESET
  await type(input, "RESET");
  expect(button("Confirm reset data").disabled).toBe(false);
  await act(async () => button("Confirm reset data").click());
  expect(mutations).toEqual(["/admin/data/reset"]);
  expect(bodies).toEqual([{ confirmation: "RESET", token: "reset-2" }]);
  expect(container.textContent).toContain("Data reset. Accounts, roles, calibration locks, settings and identity mappings are kept");
  expect(container.textContent).toContain("Connect your organisation");
  expect(container.querySelector('[aria-label="Extract file"]')).not.toBeNull();
});

it("offers Clear calibrated data beside Reset, states the all-years scope, requires CLEAR and keeps extracts", async () => {
  await act(async () => root.render(<ExtractLoader />));
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;
  expect(button("Clear calibrated data").parentElement).toBe(button("Reset data").parentElement);
  await act(async () => button("Clear calibrated data").click());
  expect(container.textContent).toContain("12 calibrated records to restore across 2 review years");
  expect(container.textContent).toContain("Rationales cleared: 8");
  expect(container.textContent).toContain("Calibration reasons cleared: 5");
  expect(container.textContent).toContain("Review-exclusion decisions: 4");
  expect(container.textContent).toContain("Across every review year");
  const input = container.querySelector('[aria-label="Clear confirmation"]') as HTMLInputElement;
  await type(input, "RESET");
  expect(button("Confirm clear calibrated data").disabled).toBe(true);        // the word for Clear is CLEAR
  await type(input, "CLEAR");
  await act(async () => button("Confirm clear calibrated data").click());
  expect(mutations).toEqual(["/admin/data/clear-calibrations"]);
  expect(bodies).toEqual([{ confirmation: "CLEAR", token: "clear-1" }]);
  expect(container.textContent).toContain("Calibrated data cleared for all review years");
  expect(container.textContent).toContain("2026 is ready for calibration");
});

it("refreshes a stale preview and asks for review before trying again", async () => {
  stale = true;
  await act(async () => root.render(<ExtractLoader />));
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;
  await act(async () => button("Clear calibrated data").click());
  await type(container.querySelector('[aria-label="Clear confirmation"]') as HTMLInputElement, "CLEAR");
  await act(async () => button("Confirm clear calibrated data").click());
  expect(container.querySelector('[role="alert"]')!.textContent).toContain("Review the preview again");
  expect(container.querySelector('[aria-label="Records affected"]')).not.toBeNull();     // fresh counts shown
  expect(previews).toBe(2);
  expect((container.querySelector('[aria-label="Clear confirmation"]') as HTMLInputElement).value).toBe("");
  await type(container.querySelector('[aria-label="Clear confirmation"]') as HTMLInputElement, "CLEAR");
  await act(async () => button("Confirm clear calibrated data").click());
  expect(bodies.at(-1)).toEqual({ confirmation: "CLEAR", token: "clear-2" });
});

it("does not allow Clear while a review year is locked", async () => {
  lockedYears = ["2025"];
  await act(async () => root.render(<ExtractLoader />));
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;
  await act(async () => button("Clear calibrated data").click());
  expect(container.textContent).toContain("Locked review years: 2025");
  await type(container.querySelector('[aria-label="Clear confirmation"]') as HTMLInputElement, "CLEAR");
  expect(button("Confirm clear calibrated data").disabled).toBe(true);
});
