import React,{act} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import {CalibrationHistory,CalibrationAttribution} from "./CalibrationHistory";
const request=vi.hoisted(()=>vi.fn());
vi.mock('../api',()=>({apiRequest:request}));
it('shows a compact count and expands grouped decisions with every rationale revision',async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 const entry={id:1,kind:'rating',from_rating:5,to_rating:3,rationale:'Initial evidence',reason:'Consistent standards',actor_id:'manager-id',actor_name:'Manager A',actor_role:'manager',created_at:'2026-11-03T10:00:00Z',retained_rationale:false,metadata_recorded:true};
 request.mockResolvedValue(new Response(JSON.stringify({change_count:1,decisions:[{id:1,entries:[entry,{...entry,id:2,kind:'rationale',rationale:'Expanded evidence'}]}]})));
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<CalibrationHistory employeeId="A" cycleId="review" previousYear={false} revision="1"/>));
 expect(host.textContent).toContain('1 change');expect(host.textContent).not.toContain('Initial evidence');
 await act(async()=>host.querySelector<HTMLButtonElement>('button')!.click());
 expect(host.querySelectorAll('article')).toHaveLength(1);
 expect(host.textContent).toContain('5 to 3');expect(host.textContent).toContain('Manager A');expect(host.textContent).toContain('Expanded evidence');expect(host.textContent).toContain('Rationale revision');
 await act(async()=>root.render(<CalibrationHistory employeeId="A" cycleId="review" previousYear revision="1"/>));
 expect(request.mock.calls.at(-1)![0]).toContain('previous_year=true');
 }finally{await act(async()=>root.unmount());host.remove()}
});

it('distinguishes the rationale author from a later rating change retaining their text',async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 const entry={id:1,kind:'rationale',from_rating:4,to_rating:4,rationale:'Original explanation',reason:'',actor_id:'manager',actor_name:'Manager A',actor_role:'manager',created_at:'2026-11-03T10:00:00Z',retained_rationale:false,metadata_recorded:true};
 const data={change_count:1,decisions:[{id:1,entries:[entry]},{id:2,entries:[{...entry,id:2,kind:'rating',from_rating:4,to_rating:3,actor_id:'hrbp',actor_name:'HR Partner B',actor_role:'hr_partner',retained_rationale:true}]}]};
 const host=document.createElement('div');const root=createRoot(host);
 try{await act(async()=>root.render(<CalibrationAttribution data={data} rationale="Original explanation"/>));
 const lines=host.querySelectorAll('footer>div');expect(lines).toHaveLength(1);expect(lines[0].textContent).toContain('Rating changed by HR Partner B (HRBP)');
 }finally{await act(async()=>root.unmount())}
});
