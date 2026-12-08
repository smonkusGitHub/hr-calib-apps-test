import {useState} from "react";
import {ChoiceMenu} from "./ChoiceMenu";
import {activityTitle,type ActivityEntry} from "./ActivityDetails";

type BaseColumn='created_at'|'actor'|'action'|'target_label';
/** Optional detail columns the viewer can add; values come from each entry's recorded detail. */
export type DetailColumn='review_year'|'previous_rating'|'new_rating'|'rating_change'|'reason'|'rationale'|'previous_rationale'|'role_at_time'|'exclusion_reason';
type Column=BaseColumn|DetailColumn;

const BASE_COLUMNS:[BaseColumn,string][]=[['created_at','Time'],['actor','Account'],['action','Action'],['target_label','Employee / area']];
export const DETAIL_COLUMNS:[DetailColumn,string][]=[
  ['review_year','Review year'],['previous_rating','Previous rating'],['new_rating','New rating'],['rating_change','Rating change'],
  ['reason','Calibration reason'],['rationale','Rationale'],['previous_rationale','Previous rationale'],['role_at_time','Role at the time'],
  ['exclusion_reason','Exclusion reason'],
];
const STORAGE_KEY='cpaCalibration.activityColumns';
const ROLES:Record<string,string>={administrator:'Administrator',manager:'Manager',hr_partner:'HR partner'};

function readColumns():DetailColumn[]{
  try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');return Array.isArray(saved)?DETAIL_COLUMNS.map(([k])=>k).filter(k=>saved.includes(k)):[];}
  catch{return [];}
}
function storeColumns(columns:DetailColumn[]){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(columns));}catch{/* a per-viewer convenience only */}}

const isRating=(value:unknown):value is number|null=>value===null||typeof value==='number';
function ratingText(value:unknown):string{return value===null?'No rating':typeof value==='number'?String(value):'';}

/** Text shown (and sorted, filtered and searched) for a cell. Blank when an entry has no such detail. */
export function cellText(entry:ActivityEntry,key:Column):string{
  if(key==='action')return activityTitle(entry.action);
  if(key==='target_label')return entry.target_label||'Organisation settings';
  if(key==='created_at'||key==='actor')return entry[key];
  const d=entry.detail||{};
  if(key==='previous_rating'||key==='new_rating')return key in d?ratingText(d[key]):'';
  if(key==='rating_change'){
    if(!('previous_rating' in d)||!('new_rating' in d)||!isRating(d.previous_rating)||!isRating(d.new_rating))return '';
    const before=d.previous_rating,after=d.new_rating;
    if(before===null&&after===null)return 'No change';
    if(before===null)return 'Rating added';
    if(after===null)return 'Rating removed';
    const change=after-before;
    return change===0?'No change':`${change>0?'+':'−'}${Math.abs(Math.round(change*100)/100)}`;
  }
  if(key==='role_at_time'){const role=d.role_at_time??d.role;return role==null?'':ROLES[String(role)]||String(role);}
  const value=d[key];
  if(value==null||value===''||value==='Not recorded')return '';
  return String(value);
}

export function ActivityList({entries,onSelect}:{entries:ActivityEntry[];onSelect:(entry:ActivityEntry)=>void}){
  const [query,setQuery]=useState(''),[filters,setFilters]=useState<Partial<Record<Column,string>>>({});
  const [sort,setSort]=useState<{key:Column;asc:boolean}>({key:'created_at',asc:false}),[page,setPage]=useState(0);
  const [extra,setExtra]=useState<DetailColumn[]>(readColumns);
  const columns:[Column,string][]=[...BASE_COLUMNS,...DETAIL_COLUMNS.filter(([k])=>extra.includes(k))];
  const toggle=(key:DetailColumn)=>{
    const next=extra.includes(key)?extra.filter(k=>k!==key):DETAIL_COLUMNS.map(([k])=>k).filter(k=>k===key||extra.includes(k));
    setExtra(next);storeColumns(next);
    if(!next.includes(key)){setFilters(old=>({...old,[key]:''}));if(sort.key===key)setSort({key:'created_at',asc:false});}
  };
  const filtered=entries.filter(entry=>{
    if(query.trim()&&!`${columns.map(([k])=>cellText(entry,k)).join(' ')} ${entry.target} ${JSON.stringify(entry.detail||{})}`.toLowerCase().includes(query.trim().toLowerCase()))return false;
    return columns.every(([key])=>{
      const value=filters[key];if(!value)return true;
      if(key!=='created_at')return cellText(entry,key)===value;
      const date=new Date(entry.created_at),now=new Date();
      if(value==='today')return date.toDateString()===now.toDateString();
      return date.getTime()>=now.getTime()-Number(value)*86400000;
    });
  }).sort((a,b)=>{const result=sort.key==='created_at'?Date.parse(a.created_at)-Date.parse(b.created_at):cellText(a,sort.key).localeCompare(cellText(b,sort.key),undefined,{numeric:true});return sort.asc?result:-result});
  const last=Math.max(0,Math.ceil(filtered.length/25)-1),current=Math.min(page,last),visible=filtered.slice(current*25,current*25+25);
  const active=!!query||Object.values(filters).some(Boolean);
  return <div className="activity-list">
    <div className="activity-list-tools">
      <input type="search" aria-label="Search activity" placeholder="Search activity" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
      <span>{filtered.length} of {entries.length} activities</span>
      <details className="activity-columns">
        <summary>Columns{extra.length?` (+${extra.length})`:''}</summary>
        <fieldset><legend>Show more detail</legend>
          {DETAIL_COLUMNS.map(([key,label])=><label key={key}><input type="checkbox" checked={extra.includes(key)} onChange={()=>toggle(key)}/>{label}</label>)}
        </fieldset>
      </details>
      {active?<button className="ghost" onClick={()=>{setQuery('');setFilters({});setPage(0)}}>Clear filters</button>:null}
    </div>
    <div className="activity-table-scroll"><table><thead><tr>{columns.map(([key,label])=><th key={key} aria-sort={sort.key===key?(sort.asc?'ascending':'descending'):'none'}>
      <button className="activity-sort" aria-label={`Sort by ${label}`} onClick={()=>setSort(old=>({key,asc:old.key===key?!old.asc:true}))}>{label}<span aria-hidden="true">{sort.key===key?(sort.asc?'↑':'↓'):'↕'}</span></button>
      <ChoiceMenu label={`Filter ${label}`} value={filters[key]||''} onChange={value=>{setFilters(old=>({...old,[key]:value}));setPage(0)}} searchable={key!=='created_at'}
        options={key==='created_at'?[{value:'',label:'Any time'},{value:'today',label:'Today'},{value:'7',label:'Last 7 days'},{value:'30',label:'Last 30 days'}]
          :[{value:'',label:'All'},...[...new Set(entries.map(e=>cellText(e,key)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(value=>({value,label:value}))]}/>
    </th>)}</tr></thead>
    <tbody>{visible.map((entry,i)=><tr key={i} className="activity-row" tabIndex={0} aria-haspopup="dialog" aria-label={`View ${activityTitle(entry.action)} details`} onClick={()=>onSelect(entry)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(entry)}}}>
      {columns.map(([key])=><td key={key} className={key==='rationale'||key==='previous_rationale'?'activity-long-text':undefined}>{key==='created_at'?new Date(entry.created_at).toLocaleString():cellText(entry,key)||<span className="muted">—</span>}</td>)}
    </tr>)}</tbody></table></div>
    {!visible.length?<p>{entries.length?'No activities match your search or filters.':'No changes recorded yet.'}</p>:null}
    {last>0?<div className="activity-pagination"><button className="ghost" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current+1} of {last+1}</span><button className="ghost" disabled={current===last} onClick={()=>setPage(current+1)}>Next</button></div>:null}
  </div>;
}
