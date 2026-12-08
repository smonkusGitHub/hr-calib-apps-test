import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {applyDefinitions,defaultDefinitions,type Content,type Definition} from "../content";
import {definitionTab} from "./definitionPage";
import {SCALE} from "../constants";
const rows=[['Definition','def_text'],['General guidance','practice'],['Values','values'],['Team','team'],['Leadership','leadership'],['Performance','performance']] as const;
function savedHeadings(c:Content):Record<string,string>{
 const find=(parts:NonNullable<Content['tabs'][number]['page']>['content']):Record<string,string>|undefined=>{for(const p of parts){if(p.type==='DefinitionMatrix')return p.props.headings||{};const nested=p.type==='Columns'?[...(p.props.left||[]),...(p.props.right||[])]:p.type==='Section'?p.props.content||[]:[];const found=find(nested);if(found)return found}};
 for(const t of c.tabs){const found=find(t.page?.content||[]);if(found)return found}return {};
}
export function DefinitionsTableEditor({onClose,onPublished}:{onClose?:()=>void;onPublished?:(content:Content)=>void}){
 const [headings,setHeadings]=useState<Record<string,string>>({});
 const [content,setContent]=useState<Content|null>(null),[draft,setDraft]=useState<Definition[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[status,setStatus]=useState(''),[confirm,setConfirm]=useState(false);
 useEffect(()=>{let alive=true;apiRequest('/content/definitions').then(r=>r.json()).then((c:Content)=>{if(alive){setContent(c);setHeadings(savedHeadings(c));setDraft((c.definitions.length?c.definitions:defaultDefinitions).map(d=>({...d})));}}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty)e.preventDefault()};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty]);
 function change(v:number,key:keyof Definition,value:string){setDraft(old=>old.map(d=>d.v===v?{...d,[key]:value}:d));setDirty(true);setStatus('')}
 function heading(key:string,value:string){setHeadings(old=>({...old,[key]:value}));setDirty(true);setStatus('')}
 function cancel(){if(content)setHeadings(savedHeadings(content));setDraft((content?.definitions.length?content.definitions:defaultDefinitions).map(d=>({...d})));setDirty(false);setConfirm(false);setError('');onClose?.()}
 async function save(){if(!content)return;setBusy(true);setError('');try{
 const ratings=draft.map(d=>({rating:String(d.v),label:d.label,definition:d.def_text,practice:d.practice,values:d.values,team:d.team,leadership:d.leadership,performance:d.performance}));
 const tabs=structuredClone(content.tabs.length?content.tabs:[definitionTab(draft)]);
 const update=(parts:NonNullable<typeof tabs[number]['page']>['content'])=>{for(const part of parts){if(part.type==='DefinitionMatrix'){part.props.ratings=ratings;part.props.headings=headings;}if(part.type==='RatingDefinition'){const r=ratings.find(r=>r.rating===part.props.rating);if(r)Object.assign(part.props,r)}if(part.type==='Columns'){update(part.props.left||[]);update(part.props.right||[])}if(part.type==='Section')update(part.props.content||[])}};
 tabs.forEach(t=>{if(t.page)update(t.page.content)});
 const saved:Content=await(await apiRequest('/content/definitions',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...content,definitions:draft,tabs})})).json();
 setContent(saved);setDraft(saved.definitions);setDirty(false);setStatus('Definitions saved.');applyDefinitions(saved.definitions);window.dispatchEvent(new Event('definitions-published'));onPublished?.(saved);
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 if(!content)return <p role={error?'alert':'status'}>{error||'Loading definitions...'}</p>;
 return <section className="definitions-table-editor" aria-label="Edit definitions table">
 <div className="definitions-table-actions"><span className="muted">{dirty?'Unsaved changes':'Edit directly in the table.'}</span><button className="ghost" disabled={busy} onClick={()=>dirty?setConfirm(true):cancel()}>Cancel</button><button className="primary" disabled={busy||!dirty||draft.some(d=>!d.label.trim())} onClick={()=>void save()}>{busy?'Saving...':'Save changes'}</button></div>
 {confirm?<div role="alert" className="page-builder-notice">Discard unsaved changes?<button className="ghost" onClick={()=>setConfirm(false)}>Keep editing</button><button className="ghost" onClick={cancel}>Discard changes</button></div>:null}
 {error?<p role="alert">{error}</p>:null}{status?<p role="status">{status}</p>:null}
 <fieldset disabled={busy}><div className="definition-matrix-scroll"><table className="definition-matrix definition-matrix-edit"><thead><tr><th scope="col"><input aria-label="Guidance column heading" maxLength={80} value={headings.title ?? "Guidance"} onChange={e=>heading("title",e.target.value)}/></th>{draft.map(d=><th key={d.v} scope="col"><span className="definition-badge" style={{background:SCALE.find(s=>s.v===d.v)?.color,color:SCALE.find(s=>s.v===d.v)?.ink}}>{d.v}</span><input aria-label={`Rating ${d.v} label`} maxLength={80} value={d.label} onChange={e=>change(d.v,'label',e.target.value)}/></th>)}</tr></thead><tbody>{rows.map(([label,key])=><tr key={key}><th scope="row"><textarea aria-label={`${label} row heading`} maxLength={80} rows={2} value={headings[key==='def_text'?'definition':key] ?? label} onChange={e=>heading(key==='def_text'?'definition':key,e.target.value)}/></th>{draft.map(d=><td key={d.v}><textarea aria-label={`Rating ${d.v} ${label}`} maxLength={3000} rows={5} value={d[key]} onChange={e=>change(d.v,key,e.target.value)}/></td>)}</tr>)}</tbody></table></div></fieldset></section>
}
