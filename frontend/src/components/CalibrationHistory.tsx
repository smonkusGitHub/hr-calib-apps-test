import {useEffect,useId,useState} from "react";
import {apiRequest} from "../api";
type Entry={id:number;kind:string;from_rating:number|null;to_rating:number|null;rationale:string;reason:string;actor_id:string|null;actor_name:string;actor_role:string;created_at:string;retained_rationale:boolean;metadata_recorded:boolean};
export type History={change_count:number;decisions:{id:number;entries:Entry[]}[]};
const roleLabel=(role:string)=>({admin:'Administrator',administrator:'Administrator',hr:'HRBP',hrbp:'HRBP',hr_partner:'HRBP',manager:'Manager'}[role]||role);
export function CalibrationHistory({employeeId,sessionId,cycleId,previousYear,revision,onLoaded}:{employeeId:string;sessionId?:string|null;cycleId?:string|null;previousYear:boolean;revision:string;onLoaded?:(data:History|null)=>void}){
 const [data,setData]=useState<History|null>(null),[open,setOpen]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const id=useId();
 useEffect(()=>{const update=(event:Event)=>{if((event as CustomEvent<string>).detail===employeeId)setReload(v=>v+1)};window.addEventListener('calibration-history-updated',update);return()=>window.removeEventListener('calibration-history-updated',update)},[employeeId]);
 useEffect(()=>{let alive=true;const controller=new AbortController();setData(null);onLoaded?.(null);setError('');
 const query=new URLSearchParams();if(sessionId)query.set('session_id',sessionId);if(cycleId)query.set('cycle_id',cycleId);if(previousYear)query.set('previous_year','true');
 apiRequest(`/employees/${encodeURIComponent(employeeId)}/calibration-history?${query}`,{signal:controller.signal}).then(r=>r.json()).then((value:History)=>{if(alive){const history=Array.isArray(value.decisions)?value:{change_count:0,decisions:[]};setData(history);onLoaded?.(history)}}).catch(e=>{if(alive)setError(e.message)});
 return()=>{alive=false;controller.abort()};},[employeeId,sessionId,cycleId,previousYear,revision,reload,onLoaded]);
 return <div className="calibration-history"><button className="calibration-history-link" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}>View history{data?` \u00b7 ${data.change_count} ${data.change_count===1?'change':'changes'}`:''}<span aria-hidden="true">{open?'^':'v'}</span></button>
 {open?<div id={id} className="calibration-history-list" aria-label="Calibration history">
 {error?<p role="alert">{error}<button className="ghost" onClick={()=>setReload(v=>v+1)}>Retry</button></p>:!data?<p role="status">Loading history...</p>:!data.decisions.length?<p>No calibration changes recorded for this review year.</p>:data.decisions.map(decision=><article key={decision.id}>{decision.entries.map((entry,index)=><div className="calibration-history-entry" key={entry.id}>
 <div className="calibration-history-heading"><strong>{entry.kind==='reversal'?'Rating reversed':entry.kind==='rating'?`${entry.from_rating ?? 'Unrated'} to ${entry.to_rating ?? 'Unrated'}`:index?'Rationale revision':'Rationale updated'}</strong><time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></div>
 <div className="calibration-history-actor" title={entry.actor_id?`Account: ${entry.actor_id}`:undefined}>{entry.actor_name} &middot; {roleLabel(entry.actor_role)}</div>
 {entry.reason?<strong className="calibration-history-reason">{entry.reason}</strong>:null}
 {entry.retained_rationale?<small>Previous rationale retained at this step</small>:null}
 {entry.rationale?<p>{entry.rationale}</p>:entry.kind==='rating'?<p className="muted">Rationale not recorded at this step.</p>:null}
 {!entry.metadata_recorded?<small>Earlier record: account name, role and reason were not captured.</small>:null}
 </div>)}</article>)}
 </div>:null}</div>
}

export function CalibrationAttribution({data,rationale}:{data:History|null;rationale:string}){
 if(!data)return null;
 const entries=data.decisions.flatMap(d=>d.entries).sort((a,b)=>b.id-a.id);
 const rating=entries.find(e=>e.from_rating!==e.to_rating);
 const comment=entries.find(e=>!e.retained_rationale && e.rationale===rationale && !!rationale);
 const stamp=(entry:Entry)=><><span title={entry.actor_id?`Account: ${entry.actor_id}`:undefined}>{entry.metadata_recorded?`${entry.actor_name} (${roleLabel(entry.actor_role)})`:'Account name not recorded'}</span><span> &middot; </span><time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></>;
 const sameAuthor=rating && comment && rating.actor_id===comment.actor_id && !!rating.actor_id;
 const entry=rating || comment;
 return <footer className="calibration-attribution" aria-label="Calibration authorship">
 {entry ? <div title={`${sameAuthor ? "Rating and rationale changed" : rating ? "Rating changed" : "Rationale changed"} by ${entry.actor_name} (${roleLabel(entry.actor_role)}) - ${new Date(entry.created_at).toLocaleString()}`}>{rating ? sameAuthor?'Rating and rationale changed by ':'Rating changed by ':'Rationale changed by '}{stamp(entry)}</div> : <div>Change author and date not recorded.</div>}
 </footer>
}
