import { ChoiceMenu } from "./ChoiceMenu";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api";
import { commentText } from "../richText";

export type ExtractRule = string[] | { op: string; values: string[] };
export type ExtractFilters = Record<string, ExtractRule>;
export function FunnelIcon() {
  return <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><path d="M3 4h14l-5.5 6.5V16l-3-1.5v-4L3 4Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>;
}

export function ExtractColumnFilter({ cycleId, kind, column, filters, query, onApply, onClose }: {
  cycleId: string; kind: string; column: string; filters: ExtractFilters; query: string;
  onApply: (values: ExtractRule) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const initial = filters[column];
  const [op, setOp] = useState(Array.isArray(initial) || !initial ? "any" : initial.op);
  const [condition, setCondition] = useState<string[]>(!Array.isArray(initial) && initial ? initial.values : []);
  const [selected, setSelected] = useState<string[]>(Array.isArray(initial) ? initial : initial?.values || []);
  const [options, setOptions] = useState<{ values: { value: string; token: string; count: number }[]; total: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ column, q: query, search, filters: JSON.stringify(filters) });
      void apiRequest(`/imports/data/${encodeURIComponent(cycleId)}/${kind}/values?${params}`, { signal: controller.signal })
        .then((r) => r.json()).then((result) => { if (!controller.signal.aborted) { setOptions(result); setError(""); } })
        .catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    }, search ? 180 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [cycleId, kind, column, query, filters, search]);
  const label = (value: string) => value ? column.includes("Comment") ? commentText(value) || value : value : "(Not supplied)";
  return <dialog ref={dialog} aria-label={`Filter ${column}`} className="extract-cell-dialog extract-filter-dialog" onClose={onClose} onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
    <header><h2><FunnelIcon /> {column}</h2><button className="icon-btn" aria-label="Close column filter" onClick={() => dialog.current?.close()}>×</button></header>
    <div className="rationale-reason"><span>Condition</span><ChoiceMenu label="Column condition" value={op} onChange={setOp} options={[[ "any", "is any of"], ["not", "is not"], ["contains", "contains"], ["blank", "is blank"], ["present", "is not blank"], ...(/date|rating|weight|fte|age|amount|salary|pay/i.test(column) ? [["gte", "at least / after"], ["lte", "at most / before"], ["between", "between"]] : [])].map(([value, label]) => ({value, label}))} /></div>
    {!["any", "not", "blank", "present"].includes(op) ? <div className="filter-conditions"><input aria-label="Condition value" type={/date/i.test(column) ? "date" : ["gte", "lte", "between"].includes(op) ? "number" : "text"} value={condition[0] || ""} onChange={e => setCondition([e.target.value, ...(condition[1] ? [condition[1]] : [])])} />{op === "between" ? <input aria-label="Upper condition value" type={/date/i.test(column) ? "date" : "number"} value={condition[1] || ""} onChange={e => setCondition([condition[0] || "", e.target.value])} /> : null}</div> : null}
    {["any", "not"].includes(op) ? <>
    <input type="search" className="clean-input" aria-label="Search filter values" placeholder="Search values" maxLength={200} value={search} onChange={(e) => { setSearch(e.target.value); setOptions(null); }} />
    {error ? <p role="alert">{error}</p> : !options ? <p role="status">Loading values…</p> : <>
      <div className="extract-filter-options">{options.values.map(({ value, token, count }) => <label key={token}>
        <input type="checkbox" checked={selected.includes(token)} disabled={!selected.includes(token) && selected.length >= 100} onChange={(e) => setSelected(e.target.checked ? [...selected, token] : selected.filter((v) => v !== token))} />
        <span title={label(value)}>{label(value)}</span><small>{count.toLocaleString()}</small>
      </label>)}</div>
      {!options.total ? <p>No matching values.</p> : options.total > 100 ? <p className="data-caption">Showing 100 of {options.total.toLocaleString()} values. Search to find more.</p> : null}
    </>}
    </> : null}
    <footer><button className="ghost" onClick={() => onApply([])}>Clear filter</button><span>{selected.length} selected</span>
      <button className="ghost" onClick={() => dialog.current?.close()}>Cancel</button><button className="primary" disabled={(op === "not" && !selected.length) || !["any", "not", "blank", "present"].includes(op) && (!condition[0] || (op === "between" && !condition[1]))} onClick={() => onApply(op === "any" ? selected : { op, values: ["not"].includes(op) ? selected : ["blank", "present"].includes(op) ? [] : op === "between" ? condition : condition.slice(0, 1) })}>Apply</button>
    </footer>
  </dialog>;
}
