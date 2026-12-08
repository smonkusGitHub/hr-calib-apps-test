import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { writeAboutAck } from "./aboutAck";
import { useApp } from "./context";
import type { Employee } from "./types";
import { employee, withEvidence } from "./testing/employee";

let reads: { id: string; signal?: AbortSignal; resolve: (row: Employee) => void }[];
let summaries = 0;
vi.mock("./api", () => ({ fetchComparisonGroups: async () => ({ groups: [], members: {} }), apiRequest: async () => ({ json: async () => ({ revision: 0, tabs: [], definitions: [] }) }),
  fetchEmployeeSummaries: async () => { summaries++; return [employee("A"), employee("B")]; },
  fetchEmployee: async (id: string, _session: string, _cycle: string, signal?: AbortSignal) => new Promise<Employee>((resolve) => reads.push({ id, signal, resolve })),
  fetchEmployees: vi.fn(), revertCalibration: vi.fn(),
  patchCalibration: async (id: string, body: { calibrated_rating: number }) => withEvidence(id, body.calibrated_rating),
}));
vi.mock("./components/MatrixView", () => ({ MatrixView: () => {
  const context = useApp();
  return <>{context.employees.map((row) => <button key={row.employee_id} onClick={() => context.select(row.employee_id)}>Select {row.employee_id}</button>)}</>;
} }));
vi.mock("./components/Drawer", () => ({ Drawer: () => {
  const context = useApp();
  return <><button onClick={() => context.setDrawerOpen(true)}>Details</button>{context.drawerOpen && context.selected ? <div>
    <span>{context.selected.employee_name}</span><span>Rating {context.selected.rating_overall_calibrated}</span>
    {context.selected.evidence_loaded === false ? "Loading details" : context.selected.goals?.map((goal) => goal.comments).join(" ")}
    <button onClick={() => context.setRating(context.selected!.employee_id, 4)}>Rate four</button>
  </div> : null}</>;
} }));

let container: HTMLDivElement; let root: Root;
beforeEach(() => {
  reads = []; summaries = 0; writeAboutAck();
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); });
async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((button) => button.textContent === label)!;
  expect(button).toBeTruthy(); await act(async () => button.click());
}

it("loads only card summaries until the selected employee's details are opened", async () => {
  await act(async () => root.render(<App initialView="matrix" sessionId="session" cycleId="2026" />));
  await click("Select A"); expect(reads).toHaveLength(0);
  await click("Details"); expect(reads.map((read) => read.id)).toEqual(["A"]);
  expect(container.textContent).toContain("Loading details");
  await act(async () => reads[0].resolve(withEvidence("A")));
  expect(container.textContent).toContain("Complete evidence for A");
  expect(summaries).toBe(1);
});

it("cancels the previous employee read and ignores its late response", async () => {
  await act(async () => root.render(<App initialView="matrix" />));
  await click("Select A"); await click("Details"); await click("Select B");
  expect(reads[0].signal?.aborted).toBe(true);
  await act(async () => reads[0].resolve(withEvidence("A")));
  expect(container.textContent).not.toContain("Complete evidence for A");
  await act(async () => reads[1].resolve(withEvidence("B")));
  expect(container.textContent).toContain("Complete evidence for B");
});

it("does not overwrite a newly saved rating with a pending older detail response", async () => {
  await act(async () => root.render(<App initialView="matrix" />));
  await click("Select A"); await click("Details"); await click("Rate four");
  await act(async () => reads[0].resolve(withEvidence("A", 3)));
  expect(container.textContent).toContain("Rating 4");
  expect(container.textContent).not.toContain("Rating 3");
});

it("does not request employees while the configuration panel is open", async () => {
  await act(async () => root.render(<App panel={<div>Configuration</div>} />));
  expect(summaries).toBe(0); expect(reads).toHaveLength(0);
});

it("tells a locked account that it can view, filter and export but not change calibrations", async () => {
  await act(async () => root.render(<App initialView="matrix" calibrationLocked />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const notice = container.querySelector(".calibration-locked-notice")!;
  expect(notice.getAttribute("role")).toBe("status");
  expect(notice.textContent).toContain("Your calibration access is locked by an administrator");
  expect(notice.textContent).toContain("You can still view, filter and export");
  await act(async () => root.render(<App initialView="matrix" />));
  expect(container.querySelector(".calibration-locked-notice")).toBeNull();
});
