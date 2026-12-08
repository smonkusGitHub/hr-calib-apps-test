import { useEffect, useRef, useState } from "react";
import { useApp } from "../context";
import { EXCLUDED, MISSING_DATA, SCALE } from "../constants";

const preference = "cpaCalibration.hiddenCategories";
export function readHiddenCategories(): string[] {
  try { const value = JSON.parse(localStorage.getItem(preference) || "[]"); return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []; } catch { return []; }
}
export function storeHiddenCategories(value: string[]) {
  try { localStorage.setItem(preference, JSON.stringify(value)); } catch { /* View preferences remain available in this session. */ }
}
export function CategoryVisibility() {
  const { employees, hiddenCategories = [], setHiddenCategories } = useApp();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  const choices = [
    ...SCALE.map(s => ({key:String(s.v),label:s.label,color:s.color})),
    ...[...new Set(employees.map(e => e.rating_overall_calibrated).filter((v): v is number => v != null && !Number.isInteger(v)))].sort((a,b) => a-b).map(v => ({key:String(v),label:`${v} rating`,color:"#7B868C"})),
    {key:"excluded",label:EXCLUDED.label,color:EXCLUDED.color},
    {key:"missing",label:MISSING_DATA.label,color:MISSING_DATA.color},
  ];
  return <div className="category-visibility" ref={root}>
    <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>Categories{hiddenCategories.length ? ` · ${hiddenCategories.length} hidden` : ""} <span aria-hidden="true">⌄</span></button>
    {open ? <div className="category-visibility-menu" role="group" aria-label="Visible categories">
      <div className="category-visibility-heading"><strong>Show categories</strong><button type="button" className="ghost" onClick={() => setHiddenCategories?.([])}>Show all</button></div>
      {choices.map(c => <label key={c.key}><input className="filter-value-check" type="checkbox" aria-label={`Show ${c.label}`} checked={!hiddenCategories.includes(c.key)} onChange={() => setHiddenCategories?.(hiddenCategories.includes(c.key) ? hiddenCategories.filter(k => k !== c.key) : [...hiddenCategories,c.key])} /><span className="category-swatch" style={{background:c.color}} /><span>{c.label}</span></label>)}
    </div> : null}
  </div>;
}
