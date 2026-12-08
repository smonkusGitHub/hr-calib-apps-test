import React, {act} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import {CategoryBandSettings} from "./CategoryBandSettings";
const saved = vi.hoisted(() => ({value:{revision:0,age:[{label:"Under 35",upper:35},{label:"35 and over",upper:null}],tenure:[{label:"Under 2",upper:2},{label:"2 and over",upper:null}]}}));
vi.mock("../api",()=>({apiRequest:async (_path:string, options?:RequestInit)=>{if(options?.method==='PUT') saved.value={...JSON.parse(options.body as string),revision:1};return new Response(JSON.stringify(saved.value));}}));
it("edits and saves shared bands and reloads persisted values",async()=>{
  (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');document.body.append(host);let root=createRoot(host);
  try {
    await act(async()=>root.render(<CategoryBandSettings/>));
    const limit=host.querySelector<HTMLInputElement>('[aria-label="age band 1 upper limit"]')!;
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(limit,'40');limit.dispatchEvent(new Event('input',{bubbles:true}));});
    const save=[...host.querySelectorAll('button')].find(b=>b.textContent==='Save bands')!;
    await act(async()=>save.click());
    expect(saved.value.age[0].upper).toBe(40);
    expect(host.textContent).toContain('Bands saved.');
    await act(async()=>{root.unmount();root=createRoot(host);root.render(<CategoryBandSettings/>);});
    expect(host.querySelector<HTMLInputElement>('[aria-label="age band 1 upper limit"]')!.value).toBe('40');
  } finally {await act(async()=>root.unmount());host.remove();}
});
