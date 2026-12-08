import React, {act} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import {Ctx,type AppCtx} from "../context";
import {AboutView} from "./AboutView";
import {DIMS} from "../constants";
import {MOVEMENT_ORDER,MOVEMENT_LABELS,MOVEMENT_DEFS} from "../movement";
vi.mock("../api",()=>({apiRequest:async()=>new Response(JSON.stringify({revision:0,tabs:[],definitions:[]}))}));
vi.mock("./aboutParts",()=>({AboutPage:()=>null,captureGuide:()=>({})}));
vi.mock("./GuideIllustration",()=>({GuideIllustration:()=>null}));
it("documents every movement category, missing history and the actual chart denominators",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(<Ctx.Provider value={{aboutAcknowledged:true,setView:vi.fn()} as unknown as AppCtx}><AboutView/></Ctx.Provider>));
    const open=async(label:string)=>act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.about-tabs button')].find(b=>b.textContent===label)!.click());
    await open('Dashboard');
    const definitions=[...host.querySelectorAll('.about-move-defs li')];
    expect(definitions).toHaveLength(MOVEMENT_ORDER.length+1);
    for (const key of [...MOVEMENT_ORDER,'noRating' as const]) {
      expect(definitions.some(li=>li.textContent?.includes(MOVEMENT_LABELS[key]) && li.textContent?.includes(MOVEMENT_DEFS[key]))).toBe(true);
    }
    expect(host.textContent).not.toContain('Only people with both ratings are classified');
    expect(host.textContent).toContain('five-percentage-point threshold');
    expect(host.textContent).toContain('only people with both ratings');
    expect(host.textContent).toContain('CEO & ELT');
    expect(host.textContent).toContain('Overview: performance by category');
    const groupings=host.querySelector('.about-dashboard-groupings')!.textContent!;
    for (const dim of DIMS) expect(groupings).toContain(dim === 'Tenure' ? 'Tenure band' : dim === 'Depth from CEO' ? 'Reporting depth' : dim === 'Role type' ? 'Employment status' : dim);
    expect(host.textContent).toContain('Each group has its own denominator');
    expect(host.textContent).toContain('position title and level');

    await open('Bell curve');
    expect(host.textContent).toContain('Leader curve');expect(host.textContent).toContain('Self curve');
    expect(host.textContent).toContain('.5 or more rounds up, anything below .5 rounds down');expect(host.textContent).toContain('3.49 is Performing, 3.73 is Advancing, 4.5 is Role modelling');expect(host.textContent).not.toContain('.8 or more');expect(host.textContent).toContain('Age band');
    await open('Calibrate');
    expect(host.textContent).toContain('New in role / LOA / other');
    expect(host.textContent).toContain('No Rating');expect(host.textContent).toContain('the Self rating and LY');
  } finally {await act(async()=>root.unmount());host.remove();}
});
