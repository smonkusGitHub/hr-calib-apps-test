import {SCALE} from "../constants";
export type RatingDefinitionProps={rating:string;label:string;definition:string;practice:string;values:string;team:string;leadership:string;performance:string};
export function RatingDefinitionPart(props:RatingDefinitionProps){
  const point=SCALE.find(s=>String(s.v)===props.rating) || SCALE[2];
  return <section className="rating-definition-part">
    <header><span style={{background:point.color,color:point.ink}}>{props.rating}</span><h3>{props.label}</h3></header>
    {props.definition ? <p>{props.definition}</p> : null}
    {props.practice ? <p className="muted">{props.practice}</p> : null}
    <dl>{([['Values',props.values],['Team',props.team],['Leadership',props.leadership],['Performance',props.performance]] as const).filter(([,text])=>text).map(([label,text])=><div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
  </section>;
}

export function DefinitionMatrix({ratings,headings={}}:{ratings:RatingDefinitionProps[];headings?:Record<string,string>}){
  const rows=[['Definition','definition'],['General guidance','practice'],['Values','values'],['Team','team'],['Leadership','leadership'],['Performance','performance']] as const;
  return <div className="definition-matrix-scroll"><table className="definition-matrix"><thead><tr><th scope="col">{headings.title ?? "Guidance"}</th>{ratings.map(r=>{const s=SCALE.find(s=>String(s.v)===r.rating)||SCALE[2];return <th scope="col" key={r.rating}><span className="definition-badge" style={{background:s.color,color:s.ink}}>{r.rating}</span>{r.label}</th>})}</tr></thead><tbody>{rows.map(([label,key])=><tr key={key}><th scope="row">{headings[key] ?? label}</th>{ratings.map(r=><td key={r.rating}>{r[key] || '—'}</td>)}</tr>)}</tbody></table></div>;
}
