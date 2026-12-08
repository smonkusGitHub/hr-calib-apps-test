import React, {act,useState} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import type {ChartConfiguration} from "chart.js";
import {Ctx,type AppCtx} from "../context";
import type {Dim,MovementKey} from "../types";
import {employee} from "../testing/employee";
import {DashboardView} from "./DashboardView";
const charts=vi.hoisted(()=>({latest:null as ChartConfiguration|null}));
vi.mock("./ChartCanvas",()=>({ChartCanvas:({config}:{config:ChartConfiguration})=>{charts.latest=config;return <div data-chart-type={config.type}/>;},renderChartImage:()=>"data:image/png;base64,chart"}));
const pdf=vi.hoisted(()=>({calls:[] as unknown[][],ok:true}));
vi.mock("../reportPdf",()=>({downloadReportPdf:(...args:unknown[])=>{pdf.calls.push(args);return pdf.ok?{ok:true}:{ok:false,reason:"Fictional failure"};}}));
it("shows one wider stacked chart, groups by age band and retains share/count calculations",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  const rows=[employee('A',{age_band:'Under 25',rating_overall_calibrated:3}),employee('B',{age_band:'Under 25',rating_overall_calibrated:4}),employee('C',{age_band:'35–44',rating_overall_calibrated:5}),employee('D',{age_band:'Under 25',rating_overall_calibrated:1,review_excluded:true})];
  function Harness(){
    const [d1,setD1]=useState<Dim>('Department');const [dashSharePct,setDashSharePct]=useState(true);
    return <Ctx.Provider value={{employees:rows,scoped:rows,dashTab:'overview',setDashTab:vi.fn(),dashSharePct,setDashSharePct,d1,setD1,selectedId:null} as unknown as AppCtx}><DashboardView/></Ctx.Provider>;
  }
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Harness/>));
    expect(host.querySelectorAll('[data-chart-type]')).toHaveLength(1);
    expect(charts.latest!.type).toBe('bar');
    expect(host.textContent).not.toContain('Mean calibrated rating per group');
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Dashboard grouping"]')!.click());
    const options=[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    expect(options.map(o=>o.textContent)).toEqual(expect.arrayContaining(['Manager','Age band','Tenure band','Function','Team','Location','Position level']));
    await act(async()=>options.find(o=>o.textContent==='Age band')!.click());
    const index=charts.latest!.data.labels!.indexOf('Under 25');
    expect(charts.latest!.data.datasets[2].data[index]).toBe(50);
    expect(charts.latest!.data.datasets[3].data[index]).toBe(50);
    expect(charts.latest!.data.datasets[0].data[index]).toBe(0);
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Count')!.click());
    expect(charts.latest!.data.datasets[2].data[index]).toBe(1);
    expect(charts.latest!.data.datasets[3].data[index]).toBe(1);
    expect(host.textContent).toContain('Calibration health');
    expect(host.textContent).toContain('Moderation activity');
  } finally {await act(async()=>root.unmount());host.remove();}
});


it("changes the manager level and aggregates deep descendants and keeps CEO & ELT in a separate single-bar view",async()=>{
  const rows=[employee('CEO',{depth:0,ancestor_ids:[]}),employee('A',{depth:1,ancestor_ids:['CEO']}),employee('B',{depth:2,ancestor_ids:['A','CEO']}),employee('C',{depth:3,ancestor_ids:['B','A','CEO'],rating_overall_calibrated:4})];
  function Harness(){return <Ctx.Provider value={{employees:rows,scoped:[rows[0],rows[1],rows[3]],dashTab:'overview',setDashTab:vi.fn(),dashSharePct:false,d1:'Manager',selectedId:null} as unknown as AppCtx}><DashboardView/></Ctx.Provider>;}
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Harness/>));
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Manager level"]')!.click());
    await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent?.startsWith('Level 1'))!.click());
    expect(charts.latest!.data.labels).toEqual(['Employee A']);
    expect(charts.latest!.data.datasets[3].data).toEqual([1]);
    expect(charts.latest!.data.datasets[2].data).toEqual([0]);
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Manager level"]')!.click());
    await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent==='Level 2')!.click());
    expect(charts.latest!.data.labels).toEqual(['Employee B']);
    expect(charts.latest!.data.datasets[3].data).toEqual([1]);
    expect(host.textContent).toContain('Showing 1 of 3 rated employees.');
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Manager level"]')!.click());
    await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent==='CEO & ELT')!.click());
    expect(charts.latest!.data.labels).toEqual(['CEO & ELT']);
    expect(charts.latest!.data.datasets[2].data).toEqual([2]);
    expect(charts.latest!.data.datasets[3].data).toEqual([0]);
    expect(host.textContent).toContain('Showing 2 of 3 rated employees.');
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Manager level"]')!.click());
    await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent?.startsWith('Level 1'))!.click());
    expect(charts.latest!.data.labels).not.toContain('CEO & ELT');

  } finally {await act(async()=>root.unmount());host.remove();}
});


it("shows Falling Star in order and opens only its matching employees",async()=>{
  const rows=[employee('Faller',{rating_overall_last_year:5,rating_overall_calibrated:2}),employee('Declined',{rating_overall_last_year:3,rating_overall_calibrated:2}),employee('Excluded',{rating_overall_last_year:4,rating_overall_calibrated:1,review_excluded:true})];
  function Harness(){const [dashMoveKey,setDashMoveKey]=useState<MovementKey|null>(null);return <Ctx.Provider value={{employees:rows,scoped:rows,dashTab:'movement',setDashTab:vi.fn(),dashSharePct:true,d1:'Department',dashMoveKey,setDashMoveKey,selectedId:null} as unknown as AppCtx}><DashboardView/></Ctx.Provider>;}
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Harness/>));
    const labels=[...host.querySelectorAll('.dash-hbar-label')].map(e=>e.textContent);
    expect(labels.indexOf('Falling Star')).toBe(labels.indexOf('Lifted to performing')+1);
    expect(labels.indexOf('Underperforming')).toBe(labels.indexOf('Falling Star')+1);
    const bar=[...host.querySelectorAll<HTMLButtonElement>('.dash-hbar')].find(e=>e.querySelector('.dash-hbar-label')?.textContent==='Falling Star')!;
    await act(async()=>bar.click());
    expect(host.querySelectorAll('.list-row')).toHaveLength(1);
    expect(host.querySelector('.list-row')!.textContent).toContain('Employee Faller');
  } finally {await act(async()=>root.unmount());host.remove();}
});


it("shows No Rating for missing ratings and review exclusions, while rated people without history enter performance groups",async()=>{
  const rows=[employee('Fresh',{rating_overall_last_year:null,rating_overall_calibrated:4}),employee('Unrated',{rating_overall_last_year:null,rating_overall_calibrated:null}),employee('Known',{rating_overall_last_year:3,rating_overall_calibrated:3}),employee('Excluded',{rating_overall_last_year:null,rating_overall_calibrated:4,review_excluded:true})];
  function Harness(){const [dashMoveKey,setDashMoveKey]=useState<MovementKey|null>(null);return <Ctx.Provider value={{employees:rows,scoped:rows,dashTab:'movement',setDashTab:vi.fn(),dashSharePct:true,d1:'Department',dashMoveKey,setDashMoveKey,selectedId:null} as unknown as AppCtx}><DashboardView/></Ctx.Provider>;}
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Harness/>));
    expect(host.querySelector('.movement-no-prior strong')!.textContent).toBe('2');
    expect(host.querySelector('.movement-no-prior')!.textContent).not.toContain('%');
    const consistent=[...host.querySelectorAll('.dash-hbar')].find(e=>e.querySelector('.dash-hbar-label')?.textContent==='Consistently performing')!;
    expect(consistent.querySelector('.dash-hbar-value')!.textContent).toBe('50%');
    await act(async()=>host.querySelector<HTMLButtonElement>('.movement-no-prior')!.click());
    expect(host.querySelectorAll('.list-row')).toHaveLength(2);
    const listText=[...host.querySelectorAll('.list-row')].map(e=>e.textContent).join(' ');
    expect(listText).toContain('Employee Unrated');
    expect(listText).toContain('Employee Excluded');
    expect(listText).not.toContain('Employee Fresh');
    expect(host.querySelector('.movement-no-prior')!.textContent).toContain('No Rating');
  } finally {await act(async()=>root.unmount());host.remove();}
});

it("groups Direct report and descendants with the same server columns as Comparison, peer teams combined",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  // Fictional peer proxy teams: A1 (with A1x below) under Manager A; B1 under Manager B; H1 hidden in the view.
  const rows=[employee('A1',{manager_employee_id:'MA',rating_overall_calibrated:4}),employee('A1x',{manager_employee_id:'A1',rating_overall_calibrated:2}),
    employee('B1',{manager_employee_id:'MB',rating_overall_calibrated:5}),employee('H1z',{manager_employee_id:'H1',rating_overall_calibrated:3})];
  const comparisonGroups={groups:[{head_id:'A1',name:'Person A1',hidden:false},{head_id:'B1',name:'Person B1',hidden:false},{head_id:'H1',name:'Hidden Head',hidden:true}],
    members:{A1:'A1',A1x:'A1',B1:'B1',H1z:'H1'}};
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Ctx.Provider value={{employees:rows,scoped:rows,dashTab:'overview',setDashTab:vi.fn(),dashSharePct:false,setDashSharePct:vi.fn(),d1:'Direct report and descendants',setD1:vi.fn(),selectedId:null,hierarchyRoot:'MA',comparisonGroups} as unknown as AppCtx}><DashboardView/></Ctx.Provider>));
    expect(charts.latest!.data.labels).toEqual(['Person A1','Person B1','Hidden Head']);
    expect(charts.latest!.data.datasets.map(d=>d.data[0])).toEqual([0,1,0,1,0]);   // A1 (4) and A1x (2) two levels down
    expect(charts.latest!.data.datasets.map(d=>d.data[2])).toEqual([0,0,1,0,0]);   // only H1z; H1's own record is absent
    expect(charts.latest!.data.labels).not.toContain('Outside the selected team');
  } finally {await act(async()=>root.unmount());host.remove();}
});

it("downloads the complete Dashboard PDF from any tab, with the report context and every section",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  pdf.calls.length=0; pdf.ok=true;
  const rows=[employee('A',{rating_overall_calibrated:5,rating_overall_last_year:3}),employee('B',{rating_overall_calibrated:2}),employee('X',{review_excluded:true})];
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const render=(dashTab:string)=>root.render(<Ctx.Provider value={{employees:rows,scoped:rows,dashTab,setDashTab:vi.fn(),dashSharePct:true,setDashSharePct:vi.fn(),d1:'Department',setD1:vi.fn(),selectedId:null,
    setDashMoveKey:vi.fn(),setDashHighRating:vi.fn(),setDashLowRating:vi.fn(),reportScope:{reviewYear:'2026',view:null,filters:['OLT : Not OLT']}} as unknown as AppCtx}><DashboardView/></Ctx.Provider>);
  try {
    for (const tab of ['overview','movement','performers']) {
      await act(async()=>render(tab));
      await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Download Dashboard PDF"]')!.click());
    }
    expect(pdf.calls).toHaveLength(3);
    for (const [context,blocks] of pdf.calls as [Record<string,unknown>,{kind:string;text?:string}[]][]) {
      expect(context).toMatchObject({title:'Calibration dashboard',reviewYear:'2026',view:null,filters:['OLT : Not OLT'],included:2,excluded:1,fileSlug:'dashboard'});
      expect(blocks.filter(b=>b.kind==='heading').map(b=>b.text)).toEqual(['Overview','Movement','Performers']);
      expect(blocks.some(b=>b.kind==='chart')).toBe(true);
    }
    pdf.ok=false;
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Download Dashboard PDF"]')!.click());
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('The PDF could not be created: Fictional failure');
  } finally {await act(async()=>root.unmount());host.remove();}
});

it("puts PDP completion, Calibration health and Moderation activity in one row beneath the full-width distribution",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  // The completion denominator includes review-excluded people; the distribution (and health) leave them out.
  const rows=[employee('A',{rating_overall_calibrated:4}),employee('B',{rating_overall_calibrated:null,rating_overall_current:null}),employee('N',{review_excluded:true,exclusion_reason:'New hire'})];
  const filters=[{id:'d',field:'department',op:'any',values:['Finance']}];
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Ctx.Provider value={{employees:rows,scoped:rows,filters,dashTab:'overview',setDashTab:vi.fn(),dashSharePct:false,setDashSharePct:vi.fn(),d1:'Department',setD1:vi.fn(),selectedId:null,reportScope:{reviewYear:'2026',view:null,filters:[]}} as unknown as AppCtx}><DashboardView/></Ctx.Provider>));
    const cards=host.querySelector('.dash-cards')!;
    expect(cards.previousElementSibling!.querySelector('[data-chart-type]')).not.toBeNull();     // chart first, full width
    expect([...cards.children].map(c=>c.querySelector('h3,.health-card-kicker')!.textContent)).toEqual(['PDP completion status','Calibration health','Moderation activity']);
    expect(cards.textContent).toContain('Of 3 employees in this view for 2026');
    expect(cards.textContent).toContain('Review exclusion: New hire');
    expect(cards.textContent).toContain('across 1 calibrated person');                            // health unchanged: excludes N and B
    const toggle=[...cards.querySelectorAll<HTMLButtonElement>('.completion-toggle')].find(b=>b.textContent?.includes('in the distribution'))!;
    await act(async()=>toggle.click());
    await act(async()=>cards.querySelector<HTMLElement>('.completion-names .list-row')!.click());   // the Dashboard's usual employee row
    expect(cards.querySelector('.completion-names .dash-list-expand')!.textContent).toContain('Overall commentary');
    expect(filters).toEqual([{id:'d',field:'department',op:'any',values:['Finance']}]);           // filters untouched
  } finally {await act(async()=>root.unmount());host.remove();}
});
