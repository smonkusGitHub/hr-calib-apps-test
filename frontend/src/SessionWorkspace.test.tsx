import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionWorkspace } from "./SessionWorkspace";

vi.mock("./App", () => ({ default: ({ sessionId, cycleId, workspaceTools, panel, onConfigure, onWorkspaceSettings }: { sessionId: string | null; cycleId: string | null; workspaceTools: React.ReactNode; panel: React.ReactNode; onConfigure?: () => void; onWorkspaceSettings?: () => void }) => {
  const [draft, setDraft] = useState("");
  return <>{onWorkspaceSettings ? <button onClick={onWorkspaceSettings}>View settings</button> : null}{onConfigure ? <button onClick={onConfigure}>Configure</button> : null}{panel || <>{workspaceTools}<div data-session={sessionId || "personal"} data-cycle={cycleId}><input aria-label="Report draft" value={draft} onChange={(e) => setDraft(e.target.value)} /></div></>}</>;
} }));

let revision = 1;
let available = true;
let fail = false;
let hidden = false;
let teamHidden = false;
let listed = false;
let exclusionBody: Record<string, unknown> = {};
let accessRevision = "initial-scope";
let teamCurrent = true;
let canRemove = true;
let canPrepare = true;
let candidateRequests = 0;
let teamsList: { employee_id: string; name: string; department?: string }[] = [{ employee_id: "M", name: "Manager" }];

vi.mock("./components/PrototypeAdmin", () => ({ PrototypeAdmin: ({ onViewCalibration }: { onViewCalibration: (id: string) => void }) => <button onClick={() => onViewCalibration("current")}>View calibration</button> }));

vi.mock("./api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  if (fail) throw new Error("Access has been revoked");
  if (path === "/sessions") return new Response(JSON.stringify(available ? [
    { id: "session1", name: "Team calibration", manager_employee_id: "M", revision, team_current: teamCurrent, can_remove: canRemove, can_prepare: canPrepare },
  ] : []), { headers: { "X-Access-Revision": accessRevision } });
  if (path === "/teams") return new Response(JSON.stringify(teamsList));
  if (path === "/sessions/session1" && options?.method === "DELETE") { available = false; return new Response(null, { status: 204 }); }
  if (path === "/review-cycles") return new Response(JSON.stringify({ active_cycle_id: "current", revision: 0, cycles: [{ id: "current", name: "2026" }, { id: "old", name: "2025" }] }));
  if (path.endsWith("/candidates")) { candidateRequests++; return new Response(JSON.stringify([
    { employee_id: "A", employee_name: "Sensitive colleague", hidden, selected: listed || hidden || teamHidden, hide_self: hidden, hide_team: teamHidden, team_hidden_count: teamHidden ? 1 : 0, descendant_count: 1, visible_descendant_count: teamHidden ? 0 : 1 },
    { employee_id: "B", employee_name: "Team member", hidden: teamHidden, selected: false, hide_self: false, hide_team: false, descendant_count: 0, visible_descendant_count: 0 },
  ]));
  }
  if (path.includes("/exclusion-choices/")) {
    exclusionBody = JSON.parse(String(options?.body));
    hidden = Boolean(exclusionBody.hide_self); teamHidden = Boolean(exclusionBody.hide_team); listed = options?.method !== "DELETE";
    revision++;
    return new Response(JSON.stringify({ revision, candidates: [
      { employee_id: "A", employee_name: "Sensitive colleague", hidden, selected: listed, hide_self: hidden, hide_team: teamHidden, team_hidden_count: teamHidden ? 1 : 0, descendant_count: 1 },
      { employee_id: "B", employee_name: "Team member", hidden: teamHidden, selected: false, hide_self: false, hide_team: false },
    ] }));
  }
  throw new Error(`Unexpected path ${path}`);
} }));

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.useFakeTimers(); revision = 1; available = true; fail = false; hidden = false; teamHidden = false; listed = false; exclusionBody = {}; accessRevision = "initial-scope"; teamCurrent = true; canRemove = true; canPrepare = true; candidateRequests = 0;
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<SessionWorkspace user={{ id: "u", role: "manager", employee_id: "M" }} name="Manager" onSignOut={() => {}} />));
});

afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); vi.useRealTimers();
});

async function chooseSession() {
  await click("View settings");
  const select = container.querySelector<HTMLSelectElement>('[aria-label="Team or session"]')!;
  await act(async () => { select.value = "session1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Open calibration");
}

async function click(text: string) {
  if (![...container.querySelectorAll("button")].some((b) => b.textContent === text) && ["Delete view", "New session"].includes(text)) await click("View settings");
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === text)!;
  expect(button).toBeTruthy();
  await act(async () => button.click());
}

it("keeps excluded names in the separate preparation view and returns to a scoped session", async () => {
  await chooseSession(); await click("View settings");
  expect(container.querySelector("[data-session]")).toBeNull();
  expect(container.textContent).not.toContain("Sensitive colleague");
  const search = container.querySelector<HTMLInputElement>('[role="combobox"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Sensitive");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector<HTMLElement>('[role="option"]')!.click());
  await click("Add"); expect(hidden).toBe(true);
  expect(container.textContent).toContain("Sensitive colleague");
  expect(container.querySelector('[aria-label="Hidden employees"]')?.textContent).toContain("Sensitive colleague");
  await click("Open calibration");
  expect(container.querySelector("[data-session]")?.getAttribute("data-session")).toBe("session1");
  expect(container.textContent).not.toContain("Sensitive colleague");
});

it("refreshes the preparation list when another participant changes exclusions", async () => {
  await chooseSession(); await click("View settings");
  expect(container.querySelector('[aria-label="Hidden employees"]')).toBeNull();
  hidden = true; revision++;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector('[aria-label="Hidden employees"]')?.textContent).toContain("Sensitive colleague");
});

it("sends Team-only selection as one operation and displays the returned hidden employees", async () => {
  await chooseSession(); await click("View settings");
  const search = container.querySelector<HTMLInputElement>('[role="combobox"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Sensitive");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector<HTMLElement>('[role="option"]')!.click());
  await click("Add");
  await act(async () => container.querySelector<HTMLInputElement>('[aria-label^="Team:"]')!.click());
  await act(async () => container.querySelector<HTMLInputElement>('[aria-label^="Self:"]')!.click());
  expect(exclusionBody).toEqual({ hide_self: false, hide_team: true, expected_revision: 3 });
  expect(revision).toBe(4);
  expect(container.querySelector('[aria-label="Hidden employees"]')!.textContent).toContain("Sensitive colleague");
  expect(container.querySelector('[aria-label="Hidden employees"]')!.textContent).not.toContain("Team member");
});

it("discards the rendered workspace after a remote exclusion revision", async () => {
  await chooseSession();
  const previous = container.querySelector("[data-session]");
  revision++;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector("[data-session]")).not.toBe(previous);
  expect(container.querySelector("[data-session]")?.getAttribute("data-session")).toBe("session1");
});

it("removes the session workspace when membership disappears without exposing personal teams", async () => {
  await chooseSession(); available = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector("[data-session]")).toBeNull();
  expect(container.textContent).toContain("Access to this view is unavailable");
});

it("removes rendered data when authorisation expires", async () => {
  await chooseSession(); fail = true;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector("[data-session]")).toBeNull();
  expect(container.textContent).toContain("Access has been revoked");
});

it("discards loaded data after an HR grant changes even when session revision is unchanged", async () => {
  await chooseSession();
  const previous = container.querySelector("[data-session]");
  accessRevision = "revoked-team-scope";
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector("[data-session]")).not.toBe(previous);
});

it("blocks a session whose team was removed by an import until another view is chosen", async () => {
  await chooseSession(); teamCurrent = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector("[data-session]")).toBeNull();
  expect(container.textContent).toContain("team is no longer in the current Workforce extract");
  await click("Return to my teams");
  expect(container.querySelector("[data-session]")?.getAttribute("data-session")).toBe("personal");
  expect(container.querySelector('option[value="session1"]')).toBeNull();
});

it("allows the creator to remove a session explicitly and clears its active view", async () => {
  await chooseSession(); await click("View settings");
  expect(container.querySelector("[data-session]")).toBeNull();
  await click("Delete view"); expect(available).toBe(true);
  await click("Keep view"); expect(available).toBe(true);
  await click("Delete view"); await click("Delete selected view"); expect(available).toBe(false);
  expect(container.textContent).toContain("Employee data, ratings and audit history are retained");
  await click("Open calibration");
  expect(container.querySelector("[data-session]")?.getAttribute("data-session")).toBe("personal");
  expect(container.querySelector('option[value="session1"]')).toBeNull();
});

it("lets the owner select and delete a previous team on the same surface without opening its data", async () => {
  teamCurrent = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  await click("View settings");
  const select = container.querySelector<HTMLSelectElement>('[aria-label="Team or session"]')!;
  expect(select.querySelector('optgroup[label="Previous teams"]')).not.toBeNull();
  await act(async () => { select.value = "session1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.textContent).toContain("team is no longer current");
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  expect(candidateRequests).toBe(0);
  expect([...container.querySelectorAll("button")].find((b) => b.textContent === "Open calibration")!.disabled).toBe(true);
  await click("Delete view"); await click("Delete selected view");
  expect(available).toBe(false);
});

it("does not offer deletion for a shared view managed by someone else", async () => {
  canRemove = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  await chooseSession(); await click("View settings");
  expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Delete view")).toBe(false);
});

it("cancels deletion when the selected view changes", async () => {
  await chooseSession(); await click("View settings"); await click("Delete view");
  const select = container.querySelector<HTMLSelectElement>('[aria-label="Team or session"]')!;
  await act(async () => { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector('[role="group"][aria-label^="Confirm deletion"]')).toBeNull();
  expect(available).toBe(true);
});

it("opens the loaded review in the personal scope instead of retaining an old session and year", async () => {
  await act(async () => root.render(<SessionWorkspace user={{ id: "u", role: "administrator", employee_id: null }} name="Administrator" prototype onSignOut={() => {}} />));
  await click("View settings");
  const cycle = container.querySelector<HTMLSelectElement>('[aria-label="Review cycle"]')!;
  await act(async () => { cycle.value = "old"; cycle.dispatchEvent(new Event("change", { bubbles: true })); });
  await chooseSession(); await click("Configure");
  teamCurrent = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.textContent).toContain("View calibration");
  await click("View calibration");
  const workspace = container.querySelector("[data-session]")!;
  expect(workspace.getAttribute("data-session")).toBe("personal");
  expect(workspace.getAttribute("data-cycle")).toBe("current");
});

it("keeps review/view controls off calibration and puts them together in settings", async () => {
  expect(container.querySelector('[aria-label="Review cycle"]')).toBeNull();
  expect(container.querySelector('[aria-label="Team or session"]')).toBeNull();
  await click("View settings");
  expect(container.querySelector('[aria-label="Review cycle"]')).not.toBeNull();
  expect(container.querySelector<HTMLSelectElement>('[aria-label="Team or session"]')!.selectedOptions[0].textContent).toBe("See all employees");
  expect(container.textContent).not.toContain("Manage sessions");
  expect(container.textContent).toContain("New session");
  await click("Open calibration");
  expect(container.querySelector('[aria-label="Review cycle"]')).toBeNull();
  expect(container.querySelector('[data-session]')).not.toBeNull();
});


it("opens editable saved views directly and keeps read-only shared views usable", async () => {
  await click("View settings");
  const select = container.querySelector<HTMLSelectElement>('[aria-label="Team or session"]')!;
  await act(async () => { select.value = "session1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector('[role="combobox"]')).not.toBeNull();
  expect(container.textContent).not.toContain("Prepare session");
  expect(candidateRequests).toBeGreaterThan(0);
  canPrepare = false; canRemove = false;
  const previousRequests = candidateRequests;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  expect(candidateRequests).toBe(previousRequests);
  expect(container.textContent).toContain("shared view");
  await click("Open calibration");
  expect(container.querySelector('[data-session]')?.getAttribute('data-session')).toBe('session1');
});

it("offers a searchable Manager proxy with every authorised manager and All my authorised teams", async () => {
  teamsList = [{ employee_id: "M", name: "Manager", department: "Finance" }, { employee_id: "D2", name: "Deep Lead", department: "Finance" },
    { employee_id: "D3", name: "Deeper Lead", department: "Payroll" }];
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<SessionWorkspace user={{ id: "u", role: "manager", employee_id: "M" }} name="Manager" onSignOut={() => {}} />));
  await click("View settings");
  const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Manager proxy"]')!;
  expect(trigger.textContent).toContain("All my authorised teams");
  await act(async () => trigger.click());
  expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual([
    "All my authorised teams✓", "Manager (your team) · M · Finance", "Deep Lead's team · D2 · Finance", "Deeper Lead's team · D3 · Payroll"]);
  const search = document.querySelector<HTMLInputElement>('[aria-label="Search manager proxy"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "payroll"); search.dispatchEvent(new Event("input", { bubbles: true })); });
  const options = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  expect(options.map((o) => o.textContent)).toEqual(["Deeper Lead's team · D3 · Payroll"]);
  await act(async () => options[0].click());
  expect(container.querySelector('[aria-label="Manager proxy"]')!.textContent).toContain("Deeper Lead's team");
  teamsList = [{ employee_id: "M", name: "Manager" }];
});
