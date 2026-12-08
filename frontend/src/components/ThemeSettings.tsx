import {ChoiceMenu} from "./ChoiceMenu";
import {THEME_PRESETS,matchingThemePreset} from "../themePresets";
import {ThemePreview} from "./ThemePreview";
import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../api";
import {DEFAULT_THEME,themeContrastIssues,applyTheme,publishTheme,type Theme,type ThemeColors} from "../theme";
const sections:{title:string;fields:[keyof ThemeColors,string][]}[]=[{title:'Calibrated changes',fields:[['changeBackground','Highlight background'],['changeBorder','Highlight border'],['changeText','Highlight text']]},{title:'Backgrounds and surfaces',fields:[['canvas','Page background'],['surface','Main surfaces'],['surfaceMuted','Secondary surfaces'],['border','Borders']]},{title:'Text and controls',fields:[['text','Main text'],['mutedText','Secondary text'],['primary','Primary controls'],['primaryText','Selected control text'],['accent','Links and focus']]},{title:'Rating colours',fields:[['rating1','1 - Underperforming'],['rating2','2 - Varying'],['rating3','3 - Performing'],['rating4','4 - Advancing'],['rating5','5 - Role modelling']]}];
export function ThemeSettings(){
 const [saved,setSaved]=useState<Theme|null>(null),[draft,setDraft]=useState<ThemeColors>({...DEFAULT_THEME}),[preview,setPreview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[reload,setReload]=useState(0);
 const baseline=useRef<ThemeColors|null>(null);
 useEffect(()=>{let alive=true;apiRequest('/settings/theme').then(r=>r.json()).then((data:Theme)=>{if(alive){setSaved(data);setDraft({...data.colors});baseline.current=data.colors}}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false;if(baseline.current)applyTheme(baseline.current)}},[reload]);
 function update(key:keyof ThemeColors,value:string){const colors={...draft,[key]:value};setDraft(colors);setStatus('');if(preview)applyTheme(colors)}
 async function save(){if(!saved)return;setBusy(true);setError('');try{const data:Theme=await(await apiRequest('/settings/theme',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:saved.revision,colors:draft})})).json();baseline.current=data.colors;setSaved(data);setDraft(data.colors);publishTheme(data.colors);setPreview(false);setStatus('Theme saved for everyone.')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const selectedPreset=matchingThemePreset(draft);
 const contrastIssues=themeContrastIssues(draft);
 const dirty=saved&&JSON.stringify(saved.colors)!==JSON.stringify(draft);
 return <section className="card theme-settings"><header><div><h2>Theme &amp; colours</h2><p>Shared colours for pages, surfaces, controls and calibrated changes.</p></div><button className="ghost" disabled={!saved||busy} onClick={()=>{setDraft({...DEFAULT_THEME});if(preview)applyTheme(DEFAULT_THEME)}}>Restore defaults</button></header>
 {error?<p role="alert">{error}<button className="ghost" onClick={()=>setReload(n=>n+1)}>Reload saved theme</button></p>:null}{status?<p role="status">{status}</p>:null}
 {!saved&&!error?<p role="status">Loading theme...</p>:null}
 <div className="theme-preset-row"><label>Theme preset<ChoiceMenu label="Theme preset" disabled={!saved||busy} value={selectedPreset?.id||'custom'} options={[...THEME_PRESETS.map(preset=>({value:preset.id,label:preset.label})),...(!selectedPreset?[{value:'custom',label:'Custom colours'}]:[])]} onChange={value=>{const preset=THEME_PRESETS.find(p=>p.id===value);if(preset){const colors={...preset.colors};setDraft(colors);setStatus('');if(preview)applyTheme(colors)}}}/></label><p>{selectedPreset?.description||'Your own colour combination. Choose a preset to start again, or continue editing below.'}</p></div>
 <div className="theme-settings-layout"><div className="theme-settings-fields"><fieldset disabled={!saved||busy}>{sections.map(section=><section className="theme-colour-section" key={section.title}><h3>{section.title}</h3><div className="theme-colour-grid">{section.fields.map(([key,label])=><label key={key}><span>{label}</span><input type="color" aria-label={label} value={draft[key]} onChange={e=>update(key,e.target.value)}/><code>{draft[key].toUpperCase()}</code></label>)}</div></section>)}</fieldset>

 {contrastIssues.length?<p role="alert">{contrastIssues.join(" ")}</p>:null}
 <div className="theme-actions"><button className="ghost" disabled={!saved||busy} aria-pressed={preview} onClick={()=>{if(saved){applyTheme(preview?saved.colors:draft);setPreview(!preview)}}}>{preview?'Stop preview':'Preview throughout app'}</button><button className="ghost" disabled={!saved||busy} onClick={()=>{if(saved){setDraft({...saved.colors});applyTheme(saved.colors);setPreview(false);setStatus('')}}}>Cancel</button><button className="primary" disabled={!dirty||busy||!!contrastIssues.length} onClick={()=>void save()}>{busy?'Saving...':'Save theme'}</button></div>
 </div><ThemePreview colors={draft}/></div>
 </section>
}
