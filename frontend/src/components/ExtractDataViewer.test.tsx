import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExtractDataViewer } from "./ExtractDataViewer";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../api", () => ({ apiRequest: request }));
const catalog = { active_cycle_id: "2026", comparison_cycle_id: "2025", cycles: [
  { id: "2026", name: "2026", role: "current", batch_id: "upload-current", loaded_at: "2026-10-15T01:00:00Z", filenames: { workforce: "Workforce-2026.csv" }, excluded_pdp_count: 2 },
  { id: "2025", name: "2025", role: "comparison", batch_id: "upload-prior", loaded_at: "2026-10-14T01:00:00Z", filenames: {}, excluded_pdp_count: 0 },
] };
const workforce = { cycle_id: "2026", extract: "workforce", columns: ["User/Employee ID", "First Name", "Last Name", "Gender"],
  rows: [["111", "Alan", "Tudyk", "Male"]], total: 622, matched: 622, employee_count: 622, offset: 0, limit: 25, workforce_available: true };
let container: HTMLDivElement;
let root: Root;
async function flush() { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); }); }
async function click(text: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text));
  expect(button).toBeTruthy(); await act(async () => button!.click()); await flush();
}
beforeEach(async () => {
  request.mockReset();
  request.mockImplementation(async (path: string) => {
    if (path === "/imports/data") return new Response(JSON.stringify(catalog));
    if (path.includes("/values?")) return new Response(JSON.stringify({ values: [{ value: "Alan", token: "a".repeat(64), count: 1 }], total: 1 }));
    if (path.includes("/pdp?")) return new Response(JSON.stringify({ ...workforce, extract: "pdp", total: 5000, employee_count: 607,
      columns: ["Employee User ID", "Employee name", "Goal Name", "Manager Comment"], rows: [["111", "Alan Tudyk", "Performance", '<p>Readable comment</p><img src=x onerror="alert(1)">']] }));
    return new Response(JSON.stringify(workforce));
  });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<ExtractDataViewer />)); await flush();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("shows current and comparison years and keeps an active extract click stable", async () => {
  expect(container.querySelector("select")?.value).toBe("2026");
  expect(container.textContent).toContain("2025 · Comparison");
  expect(container.textContent).toContain("Compared with 2025");
  expect(container.textContent).toContain("Workforce-2026.csv");
  expect(container.querySelector("table")?.textContent).toContain("Tudyk");
  await click("Workforce");
  expect(container.querySelector("table")?.textContent).toContain("Tudyk");
  const select = container.querySelector("select")!;
  await act(async () => { select.value = "2025"; select.dispatchEvent(new Event("change", { bubbles: true })); }); await flush();
  expect(request.mock.calls.at(-1)?.[0]).toContain("/2025/workforce?");
  expect(container.textContent).toContain("Compared with 2026");
});

it("pages, searches and lets administrators reveal all loaded columns", async () => {
  expect([...container.querySelectorAll("th")].map((c) => c.textContent)).not.toContain("Gender");
  await click("Show all"); expect([...container.querySelectorAll("th")].map((c) => c.textContent)).toContain("Gender");
  await click("Next"); expect(request.mock.calls.at(-1)?.[0]).toContain("offset=25");
  const search = container.querySelector<HTMLInputElement>('[placeholder="Search name, employee ID or any value"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Alan");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 230)); });
  expect(request.mock.calls.at(-1)?.[0]).toContain("q=Alan&offset=0");
});

it("shows readable PDP comments without rendering active source markup", async () => {
  await click("PDP"); await click("Show all");
  expect(container.textContent).toContain("607 employees");
  expect(container.textContent).toContain("Readable comment");
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.textContent).toContain("2 unmatched PDP employees were excluded");
});

it("explains when no extracts have been loaded", async () => {
  await act(async () => root.unmount()); root = createRoot(container);
  request.mockResolvedValue(new Response(JSON.stringify({ cycles: [], active_cycle_id: null, comparison_cycle_id: null })));
  await act(async () => root.render(<ExtractDataViewer />)); await flush();
  expect(container.textContent).toContain("No extracts loaded yet");
  expect(container.querySelector("table")).toBeNull();
});

it("applies a column funnel to the whole dataset and clears it without losing pagination", async () => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  const funnel = container.querySelector<HTMLButtonElement>('[aria-label="Filter First Name"]')!;
  await act(async () => funnel.click()); await flush();
  const option = container.querySelector<HTMLInputElement>("dialog input[type=checkbox]")!;
  await act(async () => option.click()); await click("Apply");
  const path = request.mock.calls.at(-1)![0] as string;
  expect(JSON.parse(new URL(path, "http://localhost").searchParams.get("filters")!)).toEqual({ "First Name": ["a".repeat(64)] });
  expect(container.querySelector('[aria-label="Active extract filters"]')?.textContent).toContain("First Name");
  await click("Next"); expect(request.mock.calls.at(-1)![0]).toContain("offset=25");
  await click("Clear filters");
  expect(request.mock.calls.at(-1)![0]).toContain("offset=0");
  expect(container.querySelector('[aria-label="Active extract filters"]')).toBeNull();
});
