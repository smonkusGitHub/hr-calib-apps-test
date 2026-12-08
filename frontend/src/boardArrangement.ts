import type {Employee} from "./types";
import {orig,priorRating,prop} from "./selectors";
export const BOARD_ARRANGEMENTS=[{value:'recent',label:'Recent moves'},{value:'name',label:'Name: A to Z'},{value:'name-desc',label:'Name: Z to A'},{value:'level',label:'Position level: A to Z'},{value:'level-desc',label:'Position level: Z to A'},{value:'calibrated',label:'Calibrated first'},{value:'increase',label:'Biggest increase vs LY'},{value:'decrease',label:'Biggest decrease vs LY'}] as const;
export type BoardArrangement=typeof BOARD_ARRANGEMENTS[number]['value'];
export function arrangeEmployees(employees:Employee[],arrangement:BoardArrangement):Employee[]{
 if(arrangement==='recent')return employees;
 const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
 const name=(a:Employee,b:Employee)=>collator.compare(a.employee_name,b.employee_name);
 const movement=(e:Employee)=>!e.review_excluded&&priorRating(e)!=null&&prop(e)!=null?prop(e)!-priorRating(e)!:null;
 return [...employees].sort((a,b)=>{
 if(arrangement==='name')return name(a,b);if(arrangement==='name-desc')return name(b,a);
 if(arrangement==='level'||arrangement==='level-desc'){
  if(!a.position_level?.trim())return b.position_level?.trim()?1:name(a,b);if(!b.position_level?.trim())return -1;
  return collator.compare(a.position_level,b.position_level)*(arrangement==='level'?1:-1)||name(a,b);
 }
 if(arrangement==='calibrated')return Number(prop(b)!==orig(b))-Number(prop(a)!==orig(a))||name(a,b);
 const av=movement(a),bv=movement(b);if(av==null)return bv==null?name(a,b):1;if(bv==null)return -1;
 return (arrangement==='increase'?bv-av:av-bv)||name(a,b);
 });
}
