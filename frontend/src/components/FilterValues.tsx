import { useState } from "react";
import type { FilterField, FilterRow } from "../types";

export const isCondition = (op: string) => !["any", "not"].includes(op);
export const activeFilter = (row: FilterRow) => !!row.field && (["blank", "present"].includes(row.op) || row.values.length > 0);
export function FilterValues({ spec, row, onChange }: { spec: FilterField; row: FilterRow; onChange: (values: string[]) => void }) {
  const [query, setQuery] = useState("");
  if (["blank", "present"].includes(row.op)) return null;
  if (isCondition(row.op)) return <div className="filter-conditions">
    <input aria-label={`${spec.label} value`} type={spec.key.endsWith("_date") ? "date" : ["gte", "lte", "between"].includes(row.op) ? "number" : "text"} value={row.values[0] || ""} onInput={e => onChange([e.currentTarget.value, ...(row.values[1] ? [row.values[1]] : [])])} onChange={e => onChange([e.target.value, ...(row.values[1] ? [row.values[1]] : [])])} />
    {row.op === "between" ? <input aria-label={`${spec.label} upper value`} type={spec.key.endsWith("_date") ? "date" : "number"} value={row.values[1] || ""} onInput={e => onChange([row.values[0] || "", e.currentTarget.value])} onChange={e => onChange([row.values[0] || "", e.target.value])} /> : null}
  </div>;
  const toggle = (v: string) => onChange(row.values.includes(v) ? row.values.filter(x => x !== v) : [...row.values, v]);
  if (spec.options.length < 10) return <div className="filter-pills">{spec.options.map(o => <button type="button" className="chip" aria-pressed={row.values.includes(o.v)} key={o.v} onClick={() => toggle(o.v)}>{o.l}</button>)}</div>;
  const visible = spec.options.filter(o => o.l.toLowerCase().includes(query.toLowerCase()));
  return <div className="filter-value-picker">
    <div className="filter-value-search">
      <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" strokeWidth="1.5" /><path d="m13 13 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      <input type="search" aria-label={`Search ${spec.label} values`} placeholder="Search values…" value={query} onChange={e => setQuery(e.target.value)} />
    </div>
    <div className="filter-options">{visible.map(o => <label key={o.v} data-selected={row.values.includes(o.v)}><input className="filter-value-check" type="checkbox" checked={row.values.includes(o.v)} onChange={() => toggle(o.v)} /><span>{o.l}</span></label>)}{!visible.length ? <p className="filter-value-empty">No matching values</p> : null}</div>
    <small className="filter-value-count">{row.values.length} selected</small>
  </div>;

}

export function conditionChoices(field: string) {
  if (field === "manager_descendants") return [{value:"any",label:"is any of"},{value:"not",label:"is not"}];
  const numeric = /rating|^age$|fte|tenure_years/.test(field);
  const ordered = numeric || field.endsWith("_date");
  return [{value:"any",label:"is any of"},{value:"not",label:"is not"}, ...(!ordered ? [{value:"contains",label:"contains"}] : []), {value:"blank",label:"is blank"},{value:"present",label:"is not blank"}, ...(ordered ? [{value:"gte",label:"at least / after"},{value:"lte",label:"at most / before"},{value:"between",label:"between"}] : [])];
}
