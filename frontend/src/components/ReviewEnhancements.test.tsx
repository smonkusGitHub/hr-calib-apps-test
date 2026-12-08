import {DefinitionsTableEditor} from "./DefinitionsTableEditor";
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComparisonView } from "./ComparisonView";
import { Toolbar } from "./Toolbar";
import { Ctx, type AppCtx } from "../context";
import { employee } from "../testing/employee";
import { matchesSearch, matchFilter, pctDist } from "../selectors";
import { AboutPageEditor } from "./AboutPageEditor";
import { SessionPreparation } from "./SessionPreparation";
import { captureGuide, pageForTab } from "./aboutParts";

const requests: { path: string; options?: RequestInit }[] = [];
vi.mock("../api", () => ({ apiRequest: async (path: string, options?: RequestInit) => {
  requests.push({ path, options });
  return new Response(JSON.stringify(options?.method === "PUT" ? { ...JSON.parse(String(options.body)), revision: 1 } : { revision: 0, tabs: [], definitions: [] }));
} }));
let host: HTMLDivElement; let root: Root;
beforeEach(() => { requests.length = 0; (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const rows = [{ ...employee("005193"), employee_name: "First Last", position_id: "POS-42", reports_to: "Manager A" }, { ...employee("B", { rating_overall_calibrated: 4 }), reports_to: "Manager A" }, { ...employee("C", { rating_overall_calibrated: 4 }), reports_to: "Manager A", review_excluded: true }];
function context(patch: Partial<AppCtx> = {}) {
  return { employees: rows, scoped: rows, view: "matrix", group: "reports_to", search: "", filters: [], filterDraft: [], filterPanelOpen: false, dragId: { current: null }, setFilterDraft: vi.fn(), setFilterPanelOpen: vi.fn(), setSearch: vi.fn(), setChangesOpen: vi.fn(), clearFilters: vi.fn(), removeFilter: vi.fn(), ...patch } as unknown as AppCtx;
}
it("matches surname-first, position IDs and preserves exact ID text; applies typed filters", () => {
  expect(matchesSearch(rows[0], "Last First")).toBe(true);
  expect(matchesSearch(rows[0], "POS-42")).toBe(true);
  expect(matchesSearch(rows[0], "005193")).toBe(true);
  expect(matchFilter(rows[0], { id: "f", field: "position_id", op: "contains", values: ["pos-"] })).toBe(true);
  expect(matchFilter(rows[0], { id: "f", field: "rating_overall_calibrated", op: "between", values: ["2", "3"] })).toBe(true);
  expect(matchFilter(rows[0], { id: "f", field: "location", op: "blank", values: [] })).toBe(true);
  expect(pctDist(rows)).toEqual([0, 0, 50, 50, 0]);
});
it("shows percentages within each eligible rated comparison group", async () => {
  await act(async () => root.render(<Ctx.Provider value={context()}><ComparisonView /></Ctx.Provider>));
  expect(host.textContent).toContain("2 eligible rated · 1 excluded");
  expect(host.querySelectorAll(".comparison-percentage")[1].textContent).toBe("50%|1");
  expect(host.querySelectorAll(".comparison-percentage")[1].getAttribute("title")).toContain("50% of 2 rated");
  expect(host.textContent).toContain("New in role / LOA / other");
});
it("dismisses filters with outside click and Escape without applying drafts", async () => {
  const close = vi.fn(); const apply = vi.fn();
  await act(async () => root.render(<Ctx.Provider value={context({ filterPanelOpen: true, setFilterPanelOpen: close, applyFilters: apply })}><Toolbar /></Ctx.Provider>));
  await act(async () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  expect(close).toHaveBeenCalledWith(false); expect(apply).not.toHaveBeenCalled();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(close).toHaveBeenCalledTimes(2);
});
it("edits the existing page inline, with a drawer and no preview screen, and saves explicitly", async () => {
  await act(async () => root.render(<AboutPageEditor initialTab={{ id: "guidance", label: "Guidance", blocks: [{ kind: "callout", text: "Review guidance", image: "" }] }} />));
  expect(requests.filter(r => r.options?.method === "PUT")).toHaveLength(0);
  const editor = host.querySelector('[aria-label="Edit this About page"]')!;
  expect(editor).not.toBeNull(); expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(editor.querySelector('[aria-label="Web parts and properties"]')).not.toBeNull();
  expect(editor.textContent).not.toContain("Preview draft");
  expect(editor.querySelector(".inline-edit-canvas .webpart-callout")?.textContent).toContain("Review guidance");
  await act(async () => editor.querySelector<HTMLButtonElement>(".inline-edit-toolbar .primary")!.click());
  expect(JSON.parse(String(requests.find(r => r.options?.method === "PUT")!.options!.body)).tabs[0].id).toBe("guidance");
  expect(editor.textContent).toContain("Saved.");
});
it("browses direct reports by relative depth without adding unrelated names", async () => {
  await act(async () => root.render(<SessionPreparation name="Team" candidates={[{ employee_id: "A", employee_name: "Direct colleague", hidden: false, relative_depth: 1 }, { employee_id: "B", employee_name: "Deeper colleague", hidden: false, relative_depth: 2 }]} busy={false} onSave={async () => true} onClose={() => {}} />));
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Browse matching team members")!.click());
  expect(document.querySelector('[role="listbox"]')?.textContent).toContain("Direct colleague");
  expect(document.querySelector('[role="listbox"]')?.textContent).not.toContain("Deeper colleague");
});

it("converts existing guides without capturing editor panels or losing quotations and tables", () => {
  const article = document.createElement("article");
  article.innerHTML = '<h2>Guide</h2><p>A <strong>useful</strong> paragraph.</p><blockquote>Important guidance.</blockquote><table><tbody><tr><td>One</td><td>Two</td></tr></tbody></table><div aria-hidden="true"><p>Animation only</p></div>';
  const page = captureGuide(article);
  expect(page.content.map(p => p.type)).toEqual(["Heading", "Text", "Callout", "Table"]);
  const text = pageForTab({ id: "guide", label: "Guide", blocks: [], page: { root: { props: {} }, content: [{ type: "Text", props: { id: "text", body: '<p>Safe</p><img src=x onerror="alert(1)"><script>alert(1)</script>' } }] } });
  expect(JSON.stringify(text)).toContain("Safe"); expect(JSON.stringify(text)).not.toContain("onerror"); expect(JSON.stringify(text)).not.toContain("<script");
});

it("preserves built-in illustrations and real images when a guide becomes editable", () => {
  const article = document.createElement("article");
  article.innerHTML = '<h2>Calibrate</h2><figure data-guide-illustration="kanban"><div aria-hidden="true"><p>Animated example</p></div></figure><figure><img src="/assets/example.png" alt="Calibration example"><figcaption>Example image</figcaption></figure>';
  const page = captureGuide(article);
  expect(page.content.map(p => p.type)).toEqual(["Heading", "Illustration", "Image"]);
  expect(page.content[1].props).toMatchObject({ variant: "kanban" });
  expect(page.content[2].props).toMatchObject({ image: "/assets/example.png", caption: "Example image" });
});
import { Drawer } from "./Drawer";
it("uses one editable auto-text rationale and the rating menu for the non-review category", async () => {
  const reason = vi.fn(); const exclude = vi.fn();
  function Harness() {
    const [draft, setDraft] = useState(""); const [menu, setMenu] = useState(false);
    return <Ctx.Provider value={context({ selected: { ...rows[0], rating_overall_current: 3, rating_overall_calibrated: 4, rationale: "", evidence_loaded: true, can_calibrate: true, can_manage_review: true }, selectedId: rows[0].employee_id, drawerOpen:true, openSections:{}, draft, setDraft, ratingMenu:menu, setRatingMenu:setMenu, setEligibility:exclude, setRationaleReason:reason })}><Drawer /></Ctx.Provider>;
  }
  await act(async () => root.render(<Harness />));
  expect(host.querySelector('[aria-label="Review eligibility"]')).toBeNull();
  expect(host.querySelector('[aria-label="Evidence for rationale draft"]')).toBeNull();
  expect(host.querySelectorAll('textarea')).toHaveLength(1);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Rationale reason"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b => b.textContent === "Rating standard applied too generously")!.click());
  expect(reason).toHaveBeenCalledWith("Rating standard applied too generously");
  expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toContain("The evidence supports rating 4");
  expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).not.toContain("[rating]");
  const input=host.querySelector<HTMLTextAreaElement>('textarea')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(input,"My specific explanation"); input.dispatchEvent(new Event("input",{bubbles:true})); });
  expect(input.value).toBe("My specific explanation");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.startsWith("Edit rating"))!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes("New in role / LOA / other"))!.click());
  expect(exclude).toHaveBeenCalledWith(rows[0].employee_id,true,"Other");
});

it("builds the definitions page from existing guidance and publishes only on save", async () => {
  await act(async () => root.render(<AboutPageEditor contentKey="definitions" initialTab={{id:"definitions",label:"Rating definitions",blocks:[]}} />));
  const editor=host.querySelector('[aria-label="Edit definitions page"]')!;
  expect(editor).not.toBeNull();
  expect(editor.querySelectorAll(".definition-matrix thead th")).toHaveLength(6);
  expect(requests.filter(r=>r.options?.method==="PUT")).toHaveLength(0);
  await act(async()=>editor.querySelector<HTMLButtonElement>(".inline-edit-toolbar .primary")!.click());
  const preview=[...editor.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Preview')!;
  await act(async()=>preview.click());
  expect(editor.classList.contains('is-previewing')).toBe(true);
  expect(editor.querySelectorAll('.definition-matrix tbody tr')).toHaveLength(6);
  const saved=requests.find(r=>r.options?.method==="PUT")!;
  expect(saved.path).toBe("/content/definitions");
  expect(JSON.parse(String(saved.options!.body)).definitions).toHaveLength(5);
});

it("edits definitions in table cells, saves explicitly and cancels without publishing",async()=>{
 await act(async()=>root.render(<DefinitionsTableEditor/>));
 expect(host.querySelectorAll('textarea')).toHaveLength(36);
 expect(requests.some(r=>r.options?.method==='PUT')).toBe(false);
 const heading=host.querySelector<HTMLTextAreaElement>('[aria-label="Leadership row heading"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(heading,'Leading others');heading.dispatchEvent(new Event('input',{bubbles:true}));});
 const input=host.querySelector<HTMLInputElement>('[aria-label="Rating 3 label"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Consistent performer');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Save changes')!.click());
 const saved=requests.find(r=>r.options?.method==='PUT')!;
 expect(saved.path).toBe('/content/definitions');
 const body=JSON.parse(String(saved.options!.body));
 expect(body.definitions[2].label).toBe('Consistent performer');
 expect(body.tabs[0].page.content.find((p:{type:string})=>p.type==='DefinitionMatrix').props.headings.leadership).toBe('Leading others');
 expect(body.tabs[0].page.content.find((p:{type:string})=>p.type==='DefinitionMatrix').props.ratings[2].label).toBe('Consistent performer');
 expect(host.textContent).toContain('Definitions saved.');
});
it("offers OLT only in the standard Filters panel and shows an applied OLT filter as a standard chip", async () => {
  const removeFilter = vi.fn();
  const olt = { id: "o", field: "olt", op: "any" as const, values: ["Not OLT"] };
  await act(async () => root.render(<Ctx.Provider value={context({ filters: [olt], removeFilter })}><Toolbar /></Ctx.Provider>));
  expect(host.querySelector('[aria-label="OLT filter"]')).toBeNull();                 // no standalone control
  expect(host.querySelectorAll("select")).toHaveLength(0);
  const chip = [...host.querySelectorAll<HTMLButtonElement>("button.chip")].find((b) => b.textContent?.includes("Not OLT"))!;
  expect(chip).toBeTruthy();
  await act(async () => chip.click());
  expect(removeFilter).toHaveBeenCalledWith("o");
  await act(async () => root.render(<Ctx.Provider value={context({ filterPanelOpen: true, filterDraft: [{ id: "f", field: "", op: "any", values: [] }] })}><Toolbar /></Ctx.Provider>));
  const field = host.querySelector<HTMLElement>('[aria-label="Filter field"]')!;
  await act(async () => field.click());
  expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toContain("OLT");
});
