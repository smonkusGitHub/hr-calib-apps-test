import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionPreparation, type SessionCandidate } from "./SessionPreparation";
const employees: SessionCandidate[] = [
  { employee_id: "101", employee_name: "Aaron Paul", position_title: "Finance lead", department: "Finance", hidden: false, descendant_count: 2 },
  { employee_id: "202", employee_name: "Aaron Paul", position_title: "Service lead", department: "Member Services", hidden: false },
  { employee_id: "303", employee_name: "Hidden colleague", position_title: "Analyst", department: "Finance", hidden: true },
];
let container: HTMLDivElement; let root: Root; let fail = false;
const saved = vi.fn();
function Harness() {
  const [choices, setChoices] = useState<Record<string, { self: boolean; team: boolean }>>({ "303": { self: true, team: false } });
  const [busy, setBusy] = useState(false);
  const hidden = new Set<string>();
  for (const [id, choice] of Object.entries(choices)) { if (choice.self) hidden.add(id); if (id === "101" && choice.team) { hidden.add("202"); hidden.add("303"); } }
  const rows = employees.map((employee) => ({ ...employee, hidden: hidden.has(employee.employee_id), selected: Boolean(choices[employee.employee_id]), hide_self: choices[employee.employee_id]?.self || false,
    hide_team: choices[employee.employee_id]?.team || false, team_hidden_count: choices[employee.employee_id]?.team ? 2 : 0,
    inherited_hidden: hidden.has(employee.employee_id) && !choices[employee.employee_id]?.self }));
  return <SessionPreparation name="Leadership review" candidates={rows} busy={busy} onClose={() => {}} onSave={async (employee, self, team, remove = false) => {
    saved(employee.employee_id, self, team, remove); setBusy(true); await Promise.resolve();
    if (!fail) setChoices((old) => { const next = { ...old }; if (remove) delete next[employee.employee_id]; else next[employee.employee_id] = { self, team }; return next; });
    setBusy(false); return !fail;
  }} />;
}
beforeEach(async () => { fail = false; saved.mockClear(); (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container); await act(async () => root.render(<Harness />)); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function search(value: string) { const input = container.querySelector<HTMLInputElement>('[role="combobox"]')!; await act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); return input; }
async function key(input: HTMLInputElement, value: string) { await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }))); }
async function add(id: string) { const input = await search(id); await key(input, "Enter"); await act(async () => container.querySelector<HTMLButtonElement>('[type="submit"]')!.click()); return input; }
function row(id: string) { return container.querySelector<HTMLElement>(`[data-exclusion-id="${id}"]`)!; }
async function toggle(id: string, which: "Self" | "Team") { await act(async () => row(id).querySelector<HTMLInputElement>(`[aria-label^="${which}:"]`)!.click()); }

it("puts checkboxes only on saved rows and defaults a new addition to Self", async () => {
  expect(container.querySelectorAll('[role="option"]')).toHaveLength(0); expect(container.textContent).not.toContain("Aaron Paul");
  const input = await search("101"); await key(input, "Enter");
  expect(row("101")).toBeNull(); expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
  await act(async () => container.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
  expect(saved).toHaveBeenLastCalledWith("101", true, false, false);
  expect(row("101").querySelector<HTMLInputElement>('[aria-label^="Self:"]')!.checked).toBe(true);
  expect(row("101").querySelector<HTMLInputElement>('[aria-label^="Team:"]')!.checked).toBe(false);
  expect(input.value).toBe("");
});
it("distinguishes duplicate IDs with keyboard selection and keeps accumulating saved rows", async () => {
  const input = await search("Aaron"); expect(container.querySelectorAll('[role="option"]')).toHaveLength(2);
  await key(input, "ArrowDown"); await key(input, "Enter");
  expect(saved).not.toHaveBeenCalled(); await act(async () => container.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
  expect(saved).toHaveBeenLastCalledWith("202", true, false, false);
  await add("101"); expect(container.querySelectorAll('.session-hidden-list > li')).toHaveLength(3); expect(document.activeElement).toBe(input);
});
it("groups team descendants under their manager and retains separately selected people", async () => {
  await add("101"); await toggle("101", "Team");
  expect(saved).toHaveBeenLastCalledWith("101", true, true, false);
  expect(row("202")).toBeNull(); expect(row("303")).not.toBeNull();
  expect(container.querySelector('.session-hidden-heading')!.textContent).toContain("3 hidden");
  await toggle("101", "Self"); expect(saved).toHaveBeenLastCalledWith("101", false, true, false);
  await toggle("101", "Team"); expect(row("101")).not.toBeNull();
  expect(row("101").textContent).toContain("Visible in this session");
  expect(container.querySelector('.session-hidden-heading')!.textContent).toContain("1 hidden");
});
it("lets a covered employee be selected separately and shows inherited hiding", async () => {
  await add("101"); await toggle("101", "Team");
  const input = await search("202"); expect(container.querySelector('[role="option"]')!.textContent).toContain("Hidden by another team");
  await key(input, "Enter"); await act(async () => container.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
  await toggle("202", "Self"); expect(row("202").textContent).toContain("Employee also hidden by another team");
  expect(row("202").querySelector<HTMLInputElement>('[aria-label^="Self:"]')!.checked).toBe(false);
});
it("removes an entry explicitly and makes it searchable again", async () => {
  await act(async () => row("303").querySelector<HTMLButtonElement>('button')!.click());
  expect(saved).toHaveBeenLastCalledWith("303", false, false, true); expect(row("303")).toBeNull();
  await search("303"); expect(container.querySelector('[role="option"]')!.textContent).toContain("Hidden colleague");
});
it("does not change saved checkbox state after a failed update", async () => {
  fail = true; await toggle("303", "Self");
  expect(row("303").querySelector<HTMLInputElement>('[aria-label^="Self:"]')!.checked).toBe(true);
});
it("caps large-team search results and closes the dropdown with Escape", async () => {
  const rows = Array.from({ length: 622 }, (_, index) => ({ employee_id: String(index), employee_name: `Employee ${index}`, hidden: false }));
  await act(async () => root.render(<SessionPreparation name="Organisation" candidates={rows} busy={false} onSave={async () => true} onClose={() => {}} />));
  const input = await search("Employee"); expect(container.querySelectorAll('[role="option"]')).toHaveLength(8);
  expect(container.textContent).toContain("622 matches. Showing 8"); await key(input, "Escape"); expect(input.getAttribute("aria-expanded")).toBe("false");
});
