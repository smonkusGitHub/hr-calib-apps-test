import {apiRequest} from "../api";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChartConfiguration } from "chart.js";
import { Ctx, type AppCtx } from "../context";
import type { Employee } from "../types";
import { CurveView } from "./CurveView";

const chart = vi.hoisted(() => ({ config: null as ChartConfiguration | null }));
vi.mock("./ChartCanvas", () => ({ ChartCanvas: ({ config }: { config: ChartConfiguration }) => { chart.config = config; return null; }, renderChartImage: () => "data:image/png;base64,chart" }));
const pdf = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("../reportPdf", () => ({ downloadReportPdf: (...args: unknown[]) => { pdf.calls.push(args); return { ok: true }; } }));
vi.mock('../api',()=>({apiRequest:vi.fn(async(path:string)=>new Response(JSON.stringify({review_year:'2026',dimension:new URLSearchParams(path.split('?')[1]).get('dimension'),minimum_rated:5,groups:[{label:'Finance',counts:[1,1,1,1,1],rated_count:5}]})))}));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); sessionStorage.clear(); });

it("uses the selected year's target for chart, insights and rated-population counts", async () => {
  const rows = [3, 4, null].map((rating, index) => ({ employee_id: String(index), employee_name: `Employee ${index}`,
    department: "Finance", reports_to: "Manager", rating_overall_current: rating, rating_overall_calibrated: rating })) as Employee[];
  const context = { employees: rows, scoped: rows, targetDistribution: [2, 8, 70, 15, 5], targetCycleName: "2026",
    ov: { org: true, calibrated: true, target: true, ly: false }, setOv: vi.fn(), curveBreakField: "department", curveBreakOn: {},
    setCurveBreakOn: vi.fn(), setCurveBreakField: vi.fn() } as unknown as AppCtx;
  await act(async () => root.render(<Ctx.Provider value={context}><CurveView /></Ctx.Provider>));
  expect(chart.config!.data.datasets.find((d) => d.label === "Target curve · 2026")?.data).toEqual([2, 8, 70, 15, 5]);
  expect(container.textContent).toContain("Target is 70% at a rating of 3");
  expect(container.textContent).toContain("Target is 20%");
  expect(container.querySelector('[aria-label="Target distribution"]')?.textContent).toContain("2 rated employees");
  await act(async () => root.render(<Ctx.Provider value={{ ...context, targetCycleName: "2025", targetDistribution: [5, 15, 60, 15, 5], scoped: rows.slice(0, 1) }}><CurveView /></Ctx.Provider>));
  expect(chart.config!.data.datasets.find((d) => d.label === "Target curve · 2025")?.data).toEqual([5, 15, 60, 15, 5]);
  expect(container.querySelector('[aria-label="Target distribution"]')?.textContent).toContain("1 rated employee");
});


it("compares leader and self weighted scores within the current eligible filter", async () => {
  const rows = [
    {employee_id:"A", department:"Finance", rating_overall_current:5, rating_overall_calibrated:5, calculated_rating:2.49, calculated_self_rating:3.75},
    {employee_id:"B", department:"Finance", rating_overall_current:3, rating_overall_calibrated:3, calculated_rating:3.5, calculated_self_rating:null},
    {employee_id:"C", department:"Finance", rating_overall_current:1, rating_overall_calibrated:1, calculated_rating:1, calculated_self_rating:1, review_excluded:true},
  ] as Employee[];
  const changed = vi.fn();
  const context = {employees:rows, scoped:rows, ov:{org:false, calibrated:false, target:true, ly:false, leader:true, self:true},setOv:changed,
    curveBreakField:"department",curveBreakOn:{},setCurveBreakOn:vi.fn(),setCurveBreakField:vi.fn()} as unknown as AppCtx;
  await act(async () => root.render(<Ctx.Provider value={context}><CurveView /></Ctx.Provider>));
  // Half-up at .5: leader 2.49 -> 2, 3.5 -> 4; self 3.75 -> 4.
  expect(chart.config!.data.datasets.find(d => d.label==='Leader curve · This year')?.data).toEqual([0,50,0,50,0]);
  expect(chart.config!.data.datasets.find(d => d.label==='Self curve · This year')?.data).toEqual([0,0,0,100,0]);
  await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent==='Leader curve')!.click());
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({leader:false,self:true}));
  await act(async () => root.render(<Ctx.Provider value={{...context,scoped:rows.slice(0,1)}}><CurveView /></Ctx.Provider>));
  expect(chart.config!.data.datasets.find(d => d.label==='Leader curve · This year')?.data).toEqual([0,100,0,0,0]);
  expect(rows[0].calculated_rating).toBe(2.49);
});


it("uses solid current-year and dotted historical leader/self curves and hides LY when switched off",async()=>{
  const rows=[
    {employee_id:"A",department:"Finance",rating_overall_current:5,rating_overall_calibrated:5,calculated_rating:2.75,calculated_self_rating:3.75,leader_rating_last_year:1.5,self_rating_last_year:2.49},
    {employee_id:"B",department:"Finance",rating_overall_current:3,rating_overall_calibrated:3,calculated_rating:3.5,calculated_self_rating:4.5,leader_rating_last_year:4.5,self_rating_last_year:null},
    {employee_id:"C",department:"Finance",rating_overall_current:3,rating_overall_calibrated:3,leader_rating_last_year:3,self_rating_last_year:3,review_excluded:true},
  ] as Employee[];
  const context={employees:rows,scoped:rows,ov:{org:true,calibrated:false,target:false,ly:true,leader:true,self:true},setOv:vi.fn(),curveBreakField:"department",curveBreakOn:{},setCurveBreakOn:vi.fn(),setCurveBreakField:vi.fn()} as unknown as AppCtx;
  await act(async()=>root.render(<Ctx.Provider value={context}><CurveView/></Ctx.Provider>));
  const dataset=(name:string)=>chart.config!.data.datasets.find(d=>d.label===name)! as {data:number[];borderDash?:number[];borderColor?:string};
  expect(dataset('Leader curve · This year').data).toEqual([0,0,50,50,0]);   // 2.75 -> 3, 3.5 -> 4
  expect(dataset('Leader curve · This year').borderDash).toBeUndefined();
  expect(dataset('Leader curve · Last year').data).toEqual([0,50,0,0,50]);   // 1.5 -> 2, 4.5 -> 5
  expect(dataset('Leader curve · Last year').borderDash).toEqual([2,4]);
  expect(dataset('Leader curve · Last year').borderColor).toBe(dataset('Leader curve · This year').borderColor);
  expect(dataset('Self curve · Last year').data).toEqual([0,100,0,0,0]);   // 2.49 -> 2
  expect(dataset('Self curve · Last year').borderDash).toEqual([2,4]);
  expect(dataset('Self curve · This year').borderDash).toBeUndefined();
  const options=chart.config!.options!.plugins!.legend!.labels!;
  const generate=options.generateLabels as unknown as (chart:unknown)=>{text:string;lineDash:number[];pointStyle:string;strokeStyle:string}[];
  const keys=generate({data:chart.config!.data,isDatasetVisible:()=>true});
  expect(keys.find(k=>k.text==='Self curve · This year')?.lineDash).toEqual([]);
  expect(keys.find(k=>k.text==='Self curve · Last year')?.lineDash).toEqual([2,4]);
  expect(keys.every(k=>k.pointStyle==='line')).toBe(true);
  expect(chart.config!.options!.plugins!.tooltip!.displayColors).toBe(false);

  expect(chart.config!.data.datasets.some(d=>d.label?.startsWith('Overall '))).toBe(true);
  expect(chart.config!.data.datasets.some(d=>d.label?.includes('Original'))).toBe(false);
  await act(async()=>root.render(<Ctx.Provider value={{...context,ov:{...context.ov,ly:false}}}><CurveView/></Ctx.Provider>));
  expect(chart.config!.data.datasets.some(d=>d.label?.endsWith('· Last year'))).toBe(false);
  await act(async()=>root.render(<Ctx.Provider value={{...context,scoped:rows.slice(1,2)}}><CurveView/></Ctx.Provider>));
  expect(chart.config!.data.datasets.some(d=>d.label==='Self curve · Last year')).toBe(false);
  expect(dataset('Leader curve · Last year').data).toEqual([0,0,0,0,100]);   // 4.5 -> 5
});


it("switches every curve to exact rating counts and formats tooltip units",async()=>{
  const rows=[
    {employee_id:"A",department:"Finance",rating_overall_current:3,rating_overall_calibrated:3,rating_overall_last_year:2,calculated_rating:2.75,calculated_self_rating:3.75,leader_rating_last_year:1.5,self_rating_last_year:2.49},
    {employee_id:"B",department:"Finance",rating_overall_current:3,rating_overall_calibrated:3,rating_overall_last_year:4,calculated_rating:3.5,calculated_self_rating:4.5,leader_rating_last_year:4.5,self_rating_last_year:null},
    {employee_id:"C",department:"Other",rating_overall_current:5,rating_overall_calibrated:5,rating_overall_last_year:null},
  ] as Employee[];
  const context={employees:rows,scoped:rows,targetDistribution:[0,0,100,0,0],ov:{org:true,calibrated:true,target:true,ly:true,leader:true,self:true},setOv:vi.fn(),curveBreakField:"department",curveBreakOn:{Finance:true},setCurveBreakOn:vi.fn(),setCurveBreakField:vi.fn()} as unknown as AppCtx;
  const render=()=>root.render(<Ctx.Provider value={context}><CurveView/></Ctx.Provider>);
  await act(async()=>render());
  const tooltip=()=> (chart.config!.options!.plugins!.tooltip as unknown as {callbacks:{label:(c:unknown)=>string}}).callbacks.label;
  expect(tooltip()({parsed:{y:54.5},dataset:{label:'Overall'}})).toBe('Overall: 54.5%');
  await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Count')!.click());
  const data=(name:string)=>chart.config!.data.datasets.find(d=>d.label===name)!.data;
  expect(data('Overall total · This year')).toEqual([0,0,2,0,1]);
  expect(data('Leader curve · This year')).toEqual([0,0,1,1,0]);   // 2.75 -> 3, 3.5 -> 4 (half-up at .5)
  expect(data('Leader curve · Last year')).toEqual([0,1,0,0,1]);   // 1.5 -> 2, 4.5 -> 5
  expect(data('Self curve · Last year')).toEqual([0,1,0,0,0]);
  expect(data('Finance')).toEqual([0,0,2,0,0]);
  expect(chart.config!.data.datasets.find(d=>d.label?.startsWith('Target curve'))!.data).toEqual([0,0,3,0,0]);
  expect(tooltip()({parsed:{y:2},dataset:{label:'Overall'}})).toBe('Overall: 2 people');
  expect(tooltip()({parsed:{y:1},dataset:{label:'Leader'}})).toBe('Leader: 1 person');
  // Real chart points carry both measures: count and percentage together, whichever is plotted.
  const overall=chart.config!.data.datasets.find(d=>d.label==='Overall total · This year')!;
  expect(tooltip()({parsed:{y:2},dataIndex:2,dataset:overall})).toBe('Overall total · This year: 2 people (66.7%)');
  await act(async()=>{root.unmount();root=createRoot(container);render();});
  expect(data('Overall total · This year')).toEqual([0,0,2,0,1]);
  await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Percentage')!.click());
  expect(data('Overall total · This year')).toEqual([0,0,66.7,0,33.3]);
});

it('overlays organisation aggregates independently of the scoped team and supports both chart measures',async()=>{
 const rows=[{employee_id:'OWN',department:'People and Culture',rating_overall_current:3,rating_overall_calibrated:3}] as Employee[];
 const context={employees:rows,scoped:rows,cycleId:'review-2026',ov:{org:false,calibrated:true,target:false,ly:false},setOv:vi.fn(),curveBreakField:'department',curveBreakOn:{},setCurveBreakOn:vi.fn(),setCurveBreakField:vi.fn()} as unknown as AppCtx;
 await act(async()=>root.render(<Ctx.Provider value={context}><CurveView/></Ctx.Provider>));
 const sections=[...container.querySelectorAll<HTMLDetailsElement>('details.curve-group')];
 expect(sections).toHaveLength(2);expect(sections.every(section=>!section.open)).toBe(true);
 const organisation=container.querySelector<HTMLDetailsElement>('details[aria-label="Organisation benchmarks"]')!;
 await act(async()=>organisation.querySelector('summary')!.click());expect(organisation.open).toBe(true);
 await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Organisation benchmark category"]')!.click());
 const choices=[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].map(b=>b.textContent);
 expect(choices).toContain('Age band');expect(choices).toContain('Gender');expect(choices).toContain('Tenure band');expect(choices).not.toContain('Manager');
 expect(container.querySelector('[aria-label="Your team category"]')).not.toBeNull();
 await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent==='Department')!.click());
 expect(vi.mocked(apiRequest).mock.calls.at(-1)![0]).toContain('cycle_id=review-2026');
 expect(container.textContent).toContain('At least 5 rated employees');
 await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Finance')!.click());
 const benchmark=()=>chart.config!.data.datasets.find(d=>d.label==='Benchmark: Finance (5 rated)');
 expect(benchmark()?.data).toEqual([20,20,20,20,20]);
 await act(async()=>root.render(<Ctx.Provider value={{...context,scoped:[]}}><CurveView/></Ctx.Provider>));
 expect(benchmark()?.data).toEqual([20,20,20,20,20]);
 await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Count')!.click());
 expect(benchmark()?.data).toEqual([1,1,1,1,1]);
 await act(async()=>organisation.querySelector('summary')!.click());expect(organisation.open).toBe(false);expect(benchmark()?.data).toEqual([1,1,1,1,1]);
});

it("downloads the Curve PDF for the filtered population with the report context, measure, target and values", async () => {
  pdf.calls.length = 0;
  const rows = [3, 4, null].map((rating, index) => ({ employee_id: String(index), employee_name: `Employee ${index}`, department: "Finance", reports_to: "Manager",
    rating_overall_current: rating, rating_overall_calibrated: rating, review_cycle: "2026" })) as Employee[];
  const excluded = { ...rows[0], employee_id: "X", review_excluded: true } as Employee;
  const context = { employees: [...rows, excluded], scoped: [...rows, excluded], targetDistribution: [2, 8, 70, 15, 5], targetCycleName: "2026",
    ov: { org: true, calibrated: true, target: true, ly: false }, setOv: vi.fn(), curveBreakField: "department", curveBreakOn: {},
    setCurveBreakOn: vi.fn(), setCurveBreakField: vi.fn(), reportScope: { reviewYear: "2026", view: "Finance calibration", filters: ["OLT : OLT"] } } as unknown as AppCtx;
  await act(async () => root.render(<Ctx.Provider value={context}><CurveView /></Ctx.Provider>));
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Download Curve PDF"]')!.click());
  const [reportContext, blocks] = pdf.calls[0] as [Record<string, unknown>, { kind: string; text?: string; rows?: string[][]; image?: string }[]];
  expect(reportContext).toMatchObject({ title: "Distribution curve", reviewYear: "2026", view: "Finance calibration", filters: ["OLT : OLT"], included: 3, excluded: 1, fileSlug: "curve" });
  expect(blocks.find((b) => b.kind === "chart")!.image).toBe("data:image/png;base64,chart");
  const valueRows = blocks.filter((b) => b.kind === "table")[0].rows!;
  expect(valueRows.find((r) => r[0] === "Target curve · 2026")).toEqual(["Target curve · 2026", "2%", "8%", "70%", "15%", "5%"]);
  const { targetCounts } = await import("../targetDistribution");
  expect(blocks.filter((b) => b.kind === "table")[1].rows![1]).toEqual(["Indicative people", ...targetCounts([2, 8, 70, 15, 5], 2).map(String)]);   // 2 rated people
});
