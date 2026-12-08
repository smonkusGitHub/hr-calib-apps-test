import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RevisedExtractUpload } from "./RevisedExtractUpload";
let requests: { path: string; body: Record<string, unknown> }[];
const run = { id: "run-1", status: "validated", valid: true, current_year: "2026", comparison_year: "2025",
  population: { incoming: 643, new: 643, absent_from_workforce: 622 }, years: [
    { year: "2026", role: "current", validation: { counts: { matched_employees: 614, workforce_only_employees: 29 }, issues: [{ severity: "warning", code: "position_resolution", count: 2 }] }, provenance: { workforce: { sheet: "First Release" }, pdp: { sheet: "Master Goals" }, position_resolutions: [] } },
  ] };
vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  requests.push({ path, body: JSON.parse(String(options?.body)) });
  return new Response(JSON.stringify(path.endsWith("/preview") ? { ...run, calibration_policy: JSON.parse(String(options?.body)).calibration_policy } : { ...run, status: "committed", current_cycle_id: "cycle-2026" }));
} }));
let container: HTMLDivElement; let root: Root;
beforeEach(() => { requests = []; (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
function button(text: string) { return [...container.querySelectorAll("button")].find(b => b.textContent === text)!; }
async function select(kind: string) {
  const input = container.querySelector('[aria-label="Extract type"]') as HTMLSelectElement;
  await act(async () => { input.value = kind; input.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function choose(name: string) {
  const input = container.querySelector('[aria-label="Extract file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["fixture data"], name)] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
async function review() { await act(async () => { button("Review upload").click(); await new Promise(resolve => setTimeout(resolve, 40)); }); }
async function commit() {
  expect(button("Load shared data").disabled).toBe(true);
  await act(async () => (container.querySelector('.extract-preview input[type="checkbox"]') as HTMLInputElement).click());
  await act(async () => button("Load shared data").click());
}
it("uses one drop area to commit Workforce, current PDP and historical PDP separately", async () => {
  const loaded = vi.fn(); await act(async () => root.render(<RevisedExtractUpload currentYear="2026" onLoaded={loaded} />));
  expect(container.querySelectorAll('input[type="file"]')).toHaveLength(1);
  expect(container.textContent).not.toMatch(/Mapping options|Other upload options|Previous CSV format|Round overall/);
  expect(container.querySelector('[aria-label="Review year"]')).toBeNull();
  await choose("Workforce.xlsx"); await review(); await commit();
  expect(container.textContent).toContain("Workforce extract loaded successfully");
  await select("current"); await choose("2026 PDP.xlsx"); await review(); await commit();
  await select("historical"); await choose("2025 PDP.csv"); await review(); await commit();
  expect(loaded).toHaveBeenCalledTimes(3);
  const previews = requests.filter(r => r.path.endsWith("/preview")).map(r => r.body);
  expect(previews[0].years).toEqual([]);
  expect(previews[0].workforce).toMatchObject({ name: "Workforce.xlsx", sheet: null });
  expect(previews[1]).toMatchObject({ workforce: null, current_year: "2026", comparison_year: null });
  expect(previews[1].years).toEqual([expect.objectContaining({ year: "2026", round_overall: false })]);
  expect(previews[1].years[0]).not.toHaveProperty("weight_unit");
  expect(previews[2]).toMatchObject({ workforce: null, current_year: "2026", comparison_year: "2025", preserve_comparison: true });
  expect(previews[2].years).toEqual([expect.objectContaining({ year: "2025", round_overall: false })]);
  expect(requests[1]).toEqual({ path: "/import-runs/run-1/commit", body: { acknowledge_warnings: true } });
  expect(container.querySelectorAll('input[type="file"]')).toHaveLength(1);
  expect(button("Review upload").disabled).toBe(true);
});
it("clears the file and preview when switching extract type", async () => {
  await act(async () => root.render(<RevisedExtractUpload currentYear="2026" onLoaded={vi.fn()} />));
  await choose("Workforce.xlsx"); await review(); await select("historical");
  expect(container.querySelector('[aria-label="Revised extract preview"]')).toBeNull();
  expect(container.textContent).not.toContain("Workforce.xlsx");
  expect(button("Review upload").disabled).toBe(true);
  expect((container.querySelector('[aria-label="Review year"]') as HTMLInputElement).value).toBe("2025");
});
it("accepts a single dropped PDP and detects its year", async () => {
  await act(async () => root.render(<RevisedExtractUpload onLoaded={vi.fn()} />)); await select("current");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files: [new File(["fixture"], "2027 PDP.xlsx")] } });
  await act(async () => container.querySelector('[aria-label="Extract file"]')!.closest("label")!.dispatchEvent(event));
  await review();
  expect(requests[0].body).toMatchObject({ workforce: null, current_year: "2027" });
  expect(requests[0].body.years).toEqual([expect.objectContaining({ year: "2027", sheet: null })]);
});
it("rejects multiple dropped files and unsupported formats", async () => {
  await act(async () => root.render(<RevisedExtractUpload onLoaded={vi.fn()} />));
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files: [new File(["a"], "a.csv"), new File(["b"], "b.csv")] } });
  await act(async () => container.querySelector('[aria-label="Extract file"]')!.closest("label")!.dispatchEvent(event));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Drop one extract file at a time");
  await choose("Workforce.xlsm"); await review();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Excel (.xlsx) or CSV"); expect(requests).toHaveLength(0);
});
it("blocks historical data before current data and disallows a later historical year", async () => {
  await act(async () => root.render(<RevisedExtractUpload onLoaded={vi.fn()} />)); await select("historical"); await choose("2025 PDP.csv");
  expect(button("Review upload").disabled).toBe(true); expect(container.textContent).toContain("Load current PDP data before");
  await act(async () => root.render(<RevisedExtractUpload currentYear="2026" onLoaded={vi.fn()} />)); await choose("2027 PDP.csv");
  expect(button("Review upload").disabled).toBe(true); expect(container.textContent).toContain("Historical data must be from an earlier year");
});
it("allows replacing and removing the selected file", async () => {
  await act(async () => root.render(<RevisedExtractUpload onLoaded={vi.fn()} />)); await choose("Workforce.xlsx"); await review();
  await act(async () => button("Change file").click()); await choose("replacement.csv");
  expect(container.querySelector('[aria-label="Revised extract preview"]')).toBeNull();
  await act(async () => button("Remove file").click()); expect(button("Review upload").disabled).toBe(true);
});

it("always preserves calibration during uploads and has no refresh selector", async () => {
  await act(async () => root.render(<RevisedExtractUpload currentYear="2026" onLoaded={vi.fn()} />));
  await select("current"); await choose("2026 PDP.xlsx"); await review();
  expect(requests[0].body.calibration_policy).toBe("preserve");
  expect(container.querySelector('[aria-label="Calibrated changes on reload"]')).toBeNull();
  expect(container.textContent).not.toContain("Refresh from extract");
});

it("never asks administrators for a goal weight format; the server applies the agreed rule", async () => {
  await act(async () => root.render(<RevisedExtractUpload currentYear="2026" onLoaded={vi.fn()} />));
  await select("current"); await choose("2026 PDP.xlsx");
  expect(container.querySelector('[aria-label="Goal weight format"]')).toBeNull();
  expect(container.textContent).not.toContain("Choose how goal weights are written");
  expect(button("Review upload").disabled).toBe(false);
  await review();
  expect(requests[0].body.years).toEqual([expect.objectContaining({ year: "2026" })]);
  expect(requests[0].body.years[0]).not.toHaveProperty("weight_unit");
  expect(container.textContent).toContain("when every weight in the file is between 0 and 1 they are fractions (0.125 = 12.5%); otherwise they are percentages (25 = 25%)");
});
