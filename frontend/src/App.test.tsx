import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { EmptyCalibration } from "./components/EmptyCalibration";
import { writeAboutAck } from "./aboutAck";

let fail = false;
vi.mock("./api", () => ({ fetchComparisonGroups: async () => ({ groups: [], members: {} }), apiRequest: async () => ({ json: async () => ({ revision: 0, tabs: [], definitions: [] }) }), fetchEmployeeSummaries: async () => { if (fail) throw new Error("Access expired"); return []; }, fetchEmployees: vi.fn(), fetchEmployee: vi.fn(), patchCalibration: vi.fn(), revertCalibration: vi.fn() }));
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fail = false; writeAboutAck();
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); });

it("explains an empty HR scope without rendering misleading zero-count calibration columns", async () => {
  await act(async () => root.render(<App initialView="matrix" emptyState={<EmptyCalibration role="hr_partner" hasData session={false} onCurrent={() => {}} />} />));
  expect(container.textContent).toContain("Your team access needs to be assigned");
  expect(container.textContent).toContain("Configure → Access");
  expect(container.textContent).not.toContain("Drop here");
  expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
});

it("allows explicit return to personal teams when a session has no visible employees", async () => {
  const current = vi.fn();
  await act(async () => root.render(<App initialView="matrix" emptyState={<EmptyCalibration role="administrator" hasData session onCurrent={current} />} />));
  expect(container.textContent).toContain("Employees hidden for the session are excluded");
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === "View my authorised teams")!;
  await act(async () => button.click());
  expect(current).toHaveBeenCalledOnce();
});

it("keeps navigation and account switching available after an employee request fails", async () => {
  fail = true;
  await act(async () => root.render(<App initialView="matrix" account={<button>Change account</button>} />));
  expect(container.textContent).toContain("Access expired");
  expect(container.textContent).toContain("Change account");
  expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
});
