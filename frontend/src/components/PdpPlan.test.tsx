import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PdpPlan, type PlanGoal } from "./PdpPlan";

const goals: PlanGoal[] = [
  ["performance", "My Performance Goals", "Deliver member services"],
  ["performance2", "My Performance Goals", "Improve reporting"],
  ["values", "My Values Goal", "Act with integrity"],
  ["team", "My Team Goal", "Collaborate across teams"],
  ["leadership", "My Leadership Goal", "Coach future leaders"],
  ["development", "My Development Goals", "Develop AI skills"],
  ["midyear", "Mid-Year Assessment", "Mid-year progress"],
].map(([key, section, title]) => ({ key, section, title, weight: "25% weighting", rating: 3,
  mgr: `Leader evidence: ${key}`, emp: `Employee evidence: ${key}`, metric: "Source measure", selfRating: 4 }));
let container: HTMLDivElement;
let root: Root;
function Harness({ items = goals, required = false, employeeId = "E1" }: { items?: PlanGoal[]; required?: boolean; employeeId?: string }) {
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  return <PdpPlan key={employeeId} goals={items} summary={<p>Official rating and moderation controls</p>} profile={<p>Reports to: Alex</p>}
    calculated={3.28} imported openSections={openSections} setOpenSections={setOpenSections} rationaleRequired={required} />;
}
beforeEach(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function select(label:string){await click([...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(o=>o.textContent===label)!);}
function selected(){return container.querySelector('[role="tab"][aria-selected="true"]')!.textContent;}
function panel() { return container.querySelector<HTMLElement>('.pdp-panel')!; }
async function click(element: HTMLElement) { await act(async () => element.click()); }

it("defaults to Summary and separates mid-year from the four goal tabs", async () => {
  expect(selected()).toContain("Summary");
  expect(panel().textContent).toContain("Official rating and moderation controls");
  expect(panel().textContent).not.toContain("Calculated");
  expect(container.querySelector(".pdp-plan-header")!.textContent).not.toContain("3.28");
  expect(panel().textContent).not.toContain("Mid-year progress");
  await select("Performance");
  expect(panel().textContent).not.toContain("3.28");
  expect(panel().textContent).toContain("Deliver member services");
  expect(panel().textContent).not.toContain("Develop AI skills");
  await select("Values"); expect(panel().textContent).toContain("Act with integrity");
  await select("Team / Leadership");
  expect(panel().textContent).toContain("Collaborate across teams"); expect(panel().textContent).toContain("Coach future leaders");
  await select("Development"); expect(panel().textContent).toContain("Develop AI skills");
  await select("Summary"); expect(panel().textContent).toContain("Official rating and moderation controls");
  expect(panel().textContent).not.toContain("Mid-year progress");
  await select("Mid-year"); expect(panel().textContent).toContain("Mid-year progress");
  expect(panel().textContent).not.toContain("Official rating and moderation controls"); expect(panel().textContent).not.toContain("Develop AI skills");
});

it("expands only the active section and retains evidence expansion when switching tabs", async () => {
  await select("Performance");
  await click(panel().querySelector<HTMLButtonElement>(".ghost")!);
  expect(panel().textContent).toContain("Leader evidence: performance"); expect(panel().textContent).toContain("Employee evidence: performance2");
  await select("Values"); expect(panel().textContent).not.toContain("Leader evidence: values");
  await click(panel().querySelector<HTMLButtonElement>(".pdp-goal-toggle")!);
  expect(panel().textContent).toContain("Source measure"); expect(panel().textContent).toContain("Employee self rating: 4");
  await select("Performance"); expect(panel().textContent).toContain("Leader evidence: performance2");
  await click(panel().querySelector<HTMLButtonElement>(".ghost")!);
  await select("Values"); expect(panel().textContent).toContain("Leader evidence: values");
});

it("shows all six sections and switches in one click",async()=>{
 expect(container.querySelectorAll('[role="tab"]')).toHaveLength(6);
 await select('Mid-year');expect(panel().textContent).toContain('Mid-year progress');
 expect(selected()).toContain('Mid-year');
});

it("opens required rationale in Summary, allows evidence review, and starts a new employee in Summary", async () => {
  await select("Development");
  await act(async () => root.render(<Harness required />));
  expect(selected()).toContain("Summary");
  expect(container.querySelector('[aria-label="Rationale required"]')).not.toBeNull();
  await select("Performance"); expect(selected()).toContain("Performance");
  await act(async () => root.render(<Harness employeeId="E2" />));
  expect(selected()).toContain("Summary");
});

it("shows empty sections honestly and retains unfamiliar source sections under Other", async () => {
  await act(async () => root.render(<Harness items={[{ ...goals[0], section: "Additional SAP evidence", title: "Supplementary evidence" }]} />));
  await select("Performance"); expect(panel().textContent).toContain("No goals supplied");
  await select("Other"); expect(panel().textContent).toContain("Supplementary evidence");
  await select("Mid-year"); expect(panel().textContent).toContain("No mid-year assessment supplied");
});


it("keeps employee details visible above every PDP tab", async () => {
  const profile = container.querySelector('.pdp-profile-overview')!;
  expect(profile.textContent).toContain('Reports to: Alex');
  expect(profile.closest('[role="tabpanel"]')).toBeNull();
  for (const label of ['Performance', 'Values', 'Team / Leadership', 'Development', 'Mid-year', 'Summary']) {
    await select(label);
    expect(container.querySelector('.pdp-profile-overview')).toBe(profile);
    expect(profile.closest('details')).toBeNull();
  }
});

it("shows each goal's self rating subtly beside the manager rating without expanding, and keeps expanded evidence", async () => {
  const items: PlanGoal[] = [
    { ...goals[0], rating: 3, selfRating: 4 },
    { ...goals[1], rating: null, ratingStatus: "unrated", selfRating: null, selfRatingStatus: "too_new_to_rate" },
  ];
  await act(async () => root.render(<Harness items={items} />));
  await select("Performance");
  const toggles = [...container.querySelectorAll<HTMLButtonElement>(".pdp-goal-toggle")];
  expect(toggles[0].getAttribute("aria-expanded")).toBe("false");
  expect(toggles[0].querySelector(".pdp-goal-self")!.textContent).toBe(" · Self 4");
  expect(toggles[0].textContent).toContain("Performing");                 // manager rating stays the main value
  expect(toggles[1].querySelector(".pdp-goal-self")!.textContent).toContain("Self Too new to rate");
  await click(toggles[0]);
  expect(panel().textContent).toContain("Employee self rating: 4");
  expect(panel().textContent).toContain("Employee evidence: performance");
});
