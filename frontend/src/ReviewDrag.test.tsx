import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { writeAboutAck } from "./aboutAck";
import { employee } from "./testing/employee";
import type { Employee } from "./types";

let stored: Employee[];
const writes: Record<string, unknown>[] = [];
vi.mock("./api", () => ({ fetchComparisonGroups: async () => ({ groups: [], members: {} }),
  apiRequest: async () => new Response(JSON.stringify({ revision: 0, definitions: [], tabs: [] })),
  fetchEmployeeSummaries: async () => stored.map(e => ({ ...e })), fetchEmployee: async (id: string) => stored.find(e => e.employee_id === id),
  fetchEmployees: async () => stored,
  saveEligibility: async (id: string, excluded: boolean) => { writes.push({ id, excluded }); stored = stored.map(e => e.employee_id === id ? { ...e, review_excluded: excluded, exclusion_reason: excluded ? "New hire" : "", exclusion_automatic: false } : e); return stored.find(e => e.employee_id === id)!; },
  patchCalibration: async (id: string, body: { calibrated_rating: number | null; include_in_review?: boolean }) => {
    writes.push({ id, ...body }); stored = stored.map(e => e.employee_id === id ? { ...e, rating_overall_calibrated: body.calibrated_rating, ...(body.include_in_review ? { review_excluded: false, exclusion_reason: "", exclusion_automatic: false } : {}) } : e); return stored.find(e => e.employee_id === id)!;
  }, revertCalibration: vi.fn(),
}));
vi.mock("./components/Drawer", () => ({ Drawer: () => null }));
let host: HTMLDivElement; let root: Root;
beforeEach(async () => {
  writes.length = 0; writeAboutAck(); (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stored = [employee("NEW", { employee_name: "Recent starter", short_name: "Recent starter", start_date: "2026-08-03", rating_overall_calibrated: null, rating_overall_current: null, review_excluded: true, exclusion_automatic: true, exclusion_reason: "New hire", can_manage_review: true }), employee("RATED", { employee_name: "Established colleague", short_name: "Established colleague", can_manage_review: true })];
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });
async function drag(card: Element, target: Element) {
  let value = ""; const dataTransfer = { setData: (_: string, id: string) => { value = id; }, getData: () => value, effectAllowed: "move" };
  await act(async () => {
    for (const [type, element] of [["dragstart", card], ["dragover", target], ["drop", target]] as const) {
      const event = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(event, "dataTransfer", { value: dataTransfer }); element.dispatchEvent(event);
    }
    await Promise.resolve();
  });
}
for (const view of ["matrix", "compare"] as const) {
  it(`moves people into and out of New hires in ${view}, persists after reload, and keeps Missing data distinct`, async () => {
    await act(async () => root.render(<App cycleId="2026" initialView={view} />));
    const category = (name: string) => host.querySelector(`[data-review-category="${name}"]`)!;
    const card = (name: string) => [...host.querySelectorAll(".emp-card,.person-pill")].find(e => e.textContent?.includes(name))!;
    expect(category("excluded").textContent).toContain("Recent starter");
    await drag(card("Recent starter"), category("3"));
    expect(writes.at(-1)).toMatchObject({ id: "NEW", calibrated_rating: 3, include_in_review: true });
    expect(category("3").querySelector('.emp-card,.person-pill')!.textContent).toContain('Recent starter');
    expect(category("3").textContent).toContain("Recent starter"); expect(category("excluded").textContent).not.toContain("Recent starter");
    await drag(card("Established colleague"), category("excluded"));
    expect(writes.at(-1)).toMatchObject({ id: "RATED", excluded: true });
    expect(category("excluded").textContent).toContain("Established colleague");
    await drag(card("Established colleague"), category("missing"));
    expect(writes.at(-1)).toMatchObject({ id: "RATED", calibrated_rating: null, include_in_review: true });
    expect(category("missing").textContent).toContain("Established colleague");
    await act(async () => { root.unmount(); root = createRoot(host); root.render(<App cycleId="2026" initialView={view} />); });
    expect(category("3").textContent).toContain("Recent starter"); expect(category("missing").textContent).toContain("Established colleague");
  });
}

it("applies an August date condition from the native input and keeps the starter in New hires", async () => {
  await act(async () => root.render(<App cycleId="2026" initialView="matrix" />));
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent?.startsWith("Filters"))!.click());
  const choose = async (select: HTMLSelectElement, value: string) => act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Filter field"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b => b.textContent?.replace("✓", "") === "Start date")!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Filter condition"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b => b.textContent === "at least / after")!.click());
  const input = host.querySelector<HTMLInputElement>('[aria-label="Start date value"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "2026-08-01"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Apply")!.click());
  expect(host.textContent).toContain("1 of 2 roles visible");
  expect(host.querySelector('[data-review-category="excluded"]')?.textContent).toContain("Recent starter");
  expect(host.textContent).not.toContain("Established colleague");
});


for (const view of ["matrix", "compare"] as const) {
  it(`does not replay the last employee move when unrelated text is dropped in ${view}`, async () => {
    await act(async () => root.render(<App cycleId="2026" initialView={view} />));
    const category = (name: string) => host.querySelector(`[data-review-category="${name}"]`)!;
    const card = [...host.querySelectorAll(".emp-card,.person-pill")].find(e => e.textContent?.includes("Established colleague"))!;
    await drag(card, category("2"));
    expect(stored.find(e => e.employee_id === "RATED")!.rating_overall_calibrated).toBe(2);
    const savedWrites = writes.length;
    // Moving the card unmounts its original DOM node before dragend can clear the drag state.
    // A later browser text drop must never reuse that stale employee ID.
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { getData: () => "unrelated text" } });
    await act(async () => category("5").dispatchEvent(event));
    expect(writes).toHaveLength(savedWrites);
    expect(stored.find(e => e.employee_id === "RATED")!.rating_overall_calibrated).toBe(2);
  });
}


for (const view of ["matrix", "compare"] as const) {
  it(`ignores an employee ID dropped as external text in ${view}`, async () => {
    await act(async () => root.render(<App cycleId="2026" initialView={view} />));
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { getData: () => "RATED" } });
    await act(async () => host.querySelector('[data-review-category="5"]')!.dispatchEvent(event));
    expect(writes).toHaveLength(0);
    expect(stored.find(e => e.employee_id === "RATED")!.rating_overall_calibrated).toBe(3);
  });
}


for (const view of ["matrix", "compare"] as const) {
  it(`hides categories in ${view} without changing data, remembers the choice, and restores all`, async () => {
    await act(async () => root.render(<App cycleId="2026" initialView={view} />));
    const metrics = host.querySelector('#toolbarMetrics')!.textContent;
    const open = async () => act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('Categories'))!.click());
    await open();
    await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Show Missing data"]')!.click());
    await act(async () => [...host.querySelectorAll<HTMLInputElement>('.category-visibility-menu input')].find(e => e.getAttribute('aria-label')?.includes('New in role'))!.click());
    expect(host.querySelector('[data-review-category="missing"]')).toBeNull();
    expect(host.querySelector('[data-review-category="excluded"]')).toBeNull();
    expect(host.querySelector('[data-review-category="3"]')).not.toBeNull();
    expect(host.querySelector('#toolbarMetrics')!.textContent).toBe(metrics);
    expect(writes).toHaveLength(0);
    const otherView = view === 'matrix' ? 'compare' : 'matrix';
    await act(async () => { root.unmount(); root = createRoot(host); root.render(<App cycleId="2026" initialView={otherView} />); });
    expect(host.querySelector('[data-review-category="missing"]')).toBeNull();
    expect(host.querySelector('[data-review-category="excluded"]')).toBeNull();
    await open();
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Show all')!.click());
    expect(host.querySelector('[data-review-category="missing"]')).not.toBeNull();
    expect(host.querySelector('[data-review-category="excluded"]')).not.toBeNull();
    expect(writes).toHaveLength(0);
  });
}

for(const view of ['matrix','compare'] as const){
 it(`places the latest move first in ${view}`,async()=>{
 stored=[employee('A',{employee_name:'Already here',rating_overall_current:3,rating_overall_calibrated:3}),employee('B',{employee_name:'First moved',rating_overall_current:4,rating_overall_calibrated:4}),employee('C',{employee_name:'Last moved',rating_overall_current:5,rating_overall_calibrated:5})];
 await act(async()=>root.render(<App cycleId="2026" initialView={view}/>));
 const category=()=>host.querySelector('[data-review-category="3"]')!;
 const card=(id:string)=>host.querySelector(`#emp-card-${id}`)!;
 await drag(card('B'),category());
 expect(category().querySelector('.emp-card,.person-pill')!.id).toBe('emp-card-B');
 const list=category().querySelector('.emp-card,.person-pill')!.parentElement!;list.scrollTop=300;
 await drag(card('C'),category());
 const people=[...category().querySelectorAll('.emp-card,.person-pill')];
 expect(people[0].id).toBe('emp-card-C');expect(people[1].id).toBe('emp-card-B');
 expect(people[0].parentElement!.scrollTop).toBe(0);
 });
}

it('switches compact pill view and remembers the selection',async()=>{
 await act(async()=>root.render(<App cycleId="2026" initialView="matrix"/>));
 const toggle=()=>host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Simple view"]')!;
 expect(toggle().getAttribute('aria-checked')).toBe('false');
 await act(async()=>toggle().click());
 expect(host.querySelector('.panel[data-simple-view="true"]')).not.toBeNull();
 await act(async()=>{root.unmount();root=createRoot(host);root.render(<App cycleId="2026" initialView="matrix"/>)});
 expect(toggle().getAttribute('aria-checked')).toBe('true');
 await act(async()=>toggle().click());expect(toggle().getAttribute('aria-checked')).toBe('false');
});

it('arranges both boards with a shared remembered dropdown selection',async()=>{
 stored=[employee('Z',{employee_name:'Zoe',rating_overall_calibrated:3}),employee('A',{employee_name:'Amy',rating_overall_calibrated:3})];
 await act(async()=>root.render(<App cycleId="2026" initialView="matrix"/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Arrange employees"]')!.click());
 await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent==='Name: A to Z')!.click());
 const first=()=>host.querySelector('[data-review-category="3"]')!.querySelector('.emp-card,.person-pill')!.id;
 expect(first()).toBe('emp-card-A');
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.seg-btn')].find(b=>b.textContent?.trim()==='Comparison')!.click());
 expect(first()).toBe('emp-card-A');expect(localStorage.getItem('cpaCalibration.boardArrangement')).toBe('name');
});
