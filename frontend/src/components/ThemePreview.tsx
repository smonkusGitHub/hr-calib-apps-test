import {useState,type CSSProperties} from "react";
import {readableInk,type ThemeColors} from "../theme";
export function ThemePreview({colors}:{colors:ThemeColors}){
 const [view,setView]=useState<'board'|'details'|'controls'>('board');
 const variables=Object.fromEntries(Object.entries(colors).map(([key,value])=>['--theme-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),value]));
 const style={...variables,'--theme-on-primary':readableInk(colors.primary)} as CSSProperties;
 return <aside className="theme-preview-pane" aria-label="Live theme preview"><header><div><h3>Live preview</h3><p>Sample views update as you change colours.</p></div></header>
 <div className="theme-preview-views" role="group" aria-label="Preview view">{(['board','details','controls'] as const).map(key=><button key={key} aria-pressed={view===key} onClick={()=>setView(key)}>{key==='board'?'Board':key==='details'?'Details':'Controls'}</button>)}</div>
 <div className="theme-preview-canvas" style={style} data-preview-view={view}>
 <div className="theme-sample-header"><span className="theme-sample-logo">CPA</span><strong>Calibration</strong><span className="theme-sample-link">View settings</span></div>
 {view==='board'?<>
 <div className="theme-sample-toolbar"><span>Search employee</span><span className="theme-sample-filter">Filters</span></div>
 <div className="theme-sample-board">{[2,3,4].map((rating,index)=><section key={rating}><header><i style={{background:colors[`rating${rating}` as keyof ThemeColors],color:readableInk(colors[`rating${rating}` as keyof ThemeColors])}}>{rating}</i><strong>{['Varying','Performing','Advancing'][index]}</strong></header><div className={`theme-sample-person${rating===3?' is-changed':''}`}><strong>{['Jamie Taylor','Alex Morgan','Sam Lee'][index]}</strong><small>{rating===3?'Calibrated':'Prior 3'}</small></div>{rating===3?<div className="theme-sample-person"><strong>Casey Parker</strong><small>Prior 3</small></div>:null}</section>)}</div>
 <p className="theme-sample-note">Calibrated cards use the highlight background and border.</p>
 </>:view==='details'?<>
 <div className="theme-sample-details"><strong>Alex Morgan</strong><p>Employee details &middot; Performance review</p><div className="theme-sample-tabs"><b>Summary</b><span>Performance</span><span>Values</span></div><div className="theme-sample-score"><div><small>Calibrated</small><strong>3</strong></div><div><small>Leader</small><b>3.5</b></div><div><small>Self</small><b>3</b></div><div><small>LY</small><b>4</b></div></div><div className="theme-sample-rationale"><strong>Rationale recorded</strong><p>Adjusted following review against agreed role expectations.</p><small>Rating and rationale changed by Manager</small></div></div>
 </>:<div className="theme-sample-controls"><h4>Filters and controls</h4><label>Search<input readOnly tabIndex={-1} value="Example employee"/></label><label>Department<span className="theme-sample-select">People &amp; Culture <span>v</span></span></label><div className="theme-sample-buttons"><button tabIndex={-1} className="theme-sample-primary">Apply filters</button><button tabIndex={-1} className="theme-sample-secondary">Cancel</button></div><div className="theme-sample-check"><input type="checkbox" checked readOnly tabIndex={-1}/><span>Show calibrated changes</span><span className="theme-sample-switch"><i/></span></div><a className="theme-sample-link" tabIndex={-1}>View calibration history</a><p className="theme-sample-muted">Secondary text on a secondary surface.</p></div>}
 <div className="theme-sample-scale">{[1,2,3,4,5].map(rating=><span key={rating} style={{background:colors[`rating${rating}` as keyof ThemeColors],color:readableInk(colors[`rating${rating}` as keyof ThemeColors])}}>{rating}</span>)}</div>
 </div><p className="theme-preview-note">Preview only. Save theme to apply these colours for everyone.</p></aside>
}
