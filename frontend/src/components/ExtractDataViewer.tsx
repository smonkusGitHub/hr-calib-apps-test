import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api";
import { commentText } from "../richText";
import { RichComment } from "./RichComment";
import { ExtractColumnFilter, FunnelIcon, type ExtractFilters } from "./ExtractColumnFilter";

type Kind = "workforce" | "pdp";
type LoadedCycle = { id: string; name: string; role: "current" | "comparison" | "historical"; batch_id: string;
  loaded_at: string; filenames: Partial<Record<Kind, string>>; excluded_pdp_count: number };
type Catalog = { active_cycle_id: string | null; comparison_cycle_id: string | null; cycles: LoadedCycle[] };
type TableData = { cycle_id: string; extract: Kind; columns: string[]; rows: (string | number | null)[][];
  total: number; matched: number; employee_count: number; offset: number; limit: number; workforce_available: boolean };
const roleLabel = { current: "Current review", comparison: "Comparison", historical: "Historical review" };
const initialColumns: Record<Kind, string[]> = {
  workforce: ["User/Employee ID", "First Name", "Last Name", "Title", "Manager Name", "Department", "Position Level", "Employment Status"],
  pdp: ["Employee User ID", "Employee name", "Section Name", "Section", "Goal Name", "Goal Official Rating", "Official Rating — year-end", "Overall Goal Rating", "Overall Rating", "Calculated Overall Rating"],
};

function narrativeColumn(column: string) { return /comment|metric|description|goal name/i.test(column); }

function CellDetail({ cell, onClose }: { cell: { column: string; value: string }; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label={cell.column} className="extract-cell-dialog" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
    <header><h2>{cell.column}</h2><button className="icon-btn" aria-label="Close cell detail" onClick={() => dialog.current?.close()}>×</button></header>
    {narrativeColumn(cell.column) ? <RichComment value={cell.value} /> : <p>{cell.value}</p>}
  </dialog>;
}

export function ExtractDataViewer() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [cycleId, setCycleId] = useState("");
  const [kind, setKind] = useState<Kind>("workforce");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<TableData | null>(null);
  const [columns, setColumns] = useState<string[] | null>(null);
  const [columnQuery, setColumnQuery] = useState("");
  const [error, setError] = useState("");
  const [cell, setCell] = useState<{ column: string; value: string } | null>(null);
  const [filters, setFilters] = useState<ExtractFilters>({});
  const [filterColumn, setFilterColumn] = useState<string | null>(null);
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest("/imports/data", { signal: controller.signal }).then((r) => r.json()).then((result: Catalog) => {
      if (controller.signal.aborted) return;
      setCatalog(result); setCycleId(result.cycles.find((c) => c.id === result.active_cycle_id)?.id || result.cycles[0]?.id || "");
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!cycleId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query, offset: String(offset), limit: "25", filters: filterKey });
      void apiRequest(`/imports/data/${encodeURIComponent(cycleId)}/${kind}?${params}`, { signal: controller.signal })
        .then((r) => r.json()).then((result: TableData) => { if (!controller.signal.aborted) setData(result); })
        .catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    }, query ? 200 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [cycleId, kind, query, offset, filterKey]);
  function reset() { setData(null); setOffset(0); setQuery(""); setFilters({}); setFilterColumn(null); setError(""); setCell(null); }
  function applyFilters(next: ExtractFilters) {
    setFilterColumn(null);
    if (JSON.stringify(next) === filterKey) return;
    setFilters(next); setOffset(0); setData(null); setError("");
  }
  const cycle = catalog?.cycles.find((c) => c.id === cycleId);
  const current = catalog?.cycles.find((c) => c.id === catalog.active_cycle_id);
  const comparison = catalog?.cycles.find((c) => c.id === catalog.comparison_cycle_id);
  const visible = columns || data?.columns.filter((column) => initialColumns[kind].includes(column)) || [];
  const visibleIndices = data?.columns.map((column, index) => ({ column, index })).filter(({ column }) => visible.includes(column)) || [];
  return <section className="card extract-data-viewer" aria-label="Loaded extract data">
    <header className="extract-data-heading"><div><span className="section-kicker">Loaded extracts</span><h2>View data</h2><p>Explore the Workforce and PDP fields loaded for each review.</p></div>
      {catalog?.cycles.length ? <label>Review year<select className="clean-input" value={cycleId} onChange={(e) => { reset(); setCycleId(e.target.value); }}>
        {catalog.cycles.map((c) => <option key={c.id} value={c.id}>{c.name} · {roleLabel[c.role]}</option>)}
      </select></label> : null}
    </header>
    {error ? <p role="alert" className="form-notice error">{error}</p> : null}
    {!catalog && !error ? <p role="status">Loading review years…</p> : null}
    {catalog && !catalog.cycles.length ? <div className="extract-data-empty"><h3>No extracts loaded yet</h3><p>Upload Workforce and PDP from Data to view them here.</p></div> : null}
    {cycle ? <>
      <div className="extract-review-context"><strong>{cycle.name}</strong><span className={`extract-role ${cycle.role}`}>{roleLabel[cycle.role]}</span>
        <span>{cycle.role === "comparison" ? `Compared with ${current?.name || "the current review"}` : cycle.role === "current" ? comparison ? `Compared with ${comparison.name}` : "No comparison year selected" : "Available for comparison"}</span>
      </div>
      <div className="extract-kind-tabs" role="group" aria-label="Choose extract">{(["workforce", "pdp"] as const).map((value) =>
        <button key={value} aria-pressed={kind === value} className={kind === value ? "selected" : ""} onClick={() => { if (kind === value) return; reset(); setColumns(null); setColumnQuery(""); setKind(value); }}>
          <strong>{value === "workforce" ? "Workforce" : "PDP"}</strong><span>{value === "workforce" ? "People & reporting lines" : "Goals, ratings & comments"}</span>
        </button>)}
      </div>
      <div className="extract-file-reference"><strong>{cycle.filenames?.[kind] || `${kind === "workforce" ? "Workforce" : "PDP"} extract`}</strong>
        <span>Loaded {new Date(cycle.loaded_at).toLocaleString()} · Upload {cycle.batch_id.slice(0, 8)}</span>
      </div>
      <div className="extract-data-tools"><label className="extract-data-search"><span className="sr-only">Search loaded records</span>
        <input type="search" className="clean-input" placeholder="Search name, employee ID or any value" maxLength={200} value={query} onChange={(e) => { setQuery(e.target.value); setOffset(0); setData(null); setError(""); }} />
      </label>
      {data ? <details className="extract-column-picker"><summary>Columns <span>{visible.length} of {data.columns.length}</span></summary><div>
        <input type="search" className="clean-input" aria-label="Find a column" placeholder="Find a column" value={columnQuery} onChange={(e) => setColumnQuery(e.target.value)} />
        <div className="extract-column-actions"><button className="text-action" onClick={() => setColumns(data.columns)}>Show all</button><button className="text-action" onClick={() => setColumns(null)}>Reset</button></div>
        <div className="extract-column-options">{data.columns.filter((c) => c.toLowerCase().includes(columnQuery.toLowerCase())).map((column) => <label key={column}>
          <input type="checkbox" checked={visible.includes(column)} disabled={visible.length === 1 && visible.includes(column)} onChange={(e) => setColumns(e.target.checked ? [...visible, column] : visible.filter((c) => c !== column))} />{column}
        </label>)}</div>
      </div></details> : null}</div>
      {Object.keys(filters).length ? <div className="extract-filter-chips" aria-label="Active extract filters">
        {Object.entries(filters).map(([column, values]) => <button key={column} onClick={() => setFilterColumn(column)}><FunnelIcon />{column} <strong>{Array.isArray(values) ? values.length : values.op}</strong></button>)}
        <button className="text-action" onClick={() => applyFilters({})}>Clear filters</button>
      </div> : null}
      {!data && !error ? <p role="status">Loading {kind === "workforce" ? "Workforce" : "PDP"} records…</p> : null}
      {data ? <>
        <div className="extract-record-count" role="status"><strong>{data.total.toLocaleString()} {kind === "workforce" ? "employees" : "goal & comment rows"}</strong>
          <span>{kind === "pdp" ? `${data.employee_count.toLocaleString()} employees · ` : ""}{data.columns.length} loaded columns{query || Object.keys(filters).length ? ` · ${data.matched.toLocaleString()} matching rows` : ""}</span>
        </div>
        {kind === "workforce" && !data.workforce_available ? <div className="extract-data-empty"><h3>Workforce snapshot not retained</h3><p>This review was loaded before Workforce history was retained. New uploads keep both extracts for each year.</p></div> : <>
          <div className="extract-table-scroll" tabIndex={0} role="region" aria-label={`${cycle.name} ${kind} data table`}>
            <table><caption className="sr-only">{cycle.name} {kind === "workforce" ? "Workforce" : "PDP"} · validated loaded fields</caption>
              <thead><tr>{visibleIndices.map(({ column }) => <th key={column} scope="col"><span className="extract-column-heading">{column}<button className={`extract-funnel${filters[column] ? " active" : ""}`} aria-label={`Filter ${column}`} aria-pressed={Boolean(filters[column])} onClick={() => setFilterColumn(column)}><FunnelIcon /></button></span></th>)}</tr></thead>
              <tbody>{data.rows.map((row, rowIndex) => <tr key={`${offset}-${rowIndex}`}>{visibleIndices.map(({ column, index }) => {
                const value = row[index] == null || row[index] === "" ? "" : String(row[index]);
                const readable = narrativeColumn(column) ? commentText(value) : value;
                return <td key={column}>{readable ? <button className="extract-cell" title={readable.slice(0, 500)} aria-label={`${column}: ${readable.slice(0, 100)}`} onClick={() => setCell({ column, value })}>{readable}</button> : <span className="extract-empty-cell" aria-label="Not supplied">—</span>}</td>;
              })}</tr>)}</tbody>
            </table>
            {!data.rows.length ? <p className="extract-no-results">{query || Object.keys(filters).length ? "No matching records. Try a different search or filter." : "No PDP goal rows were loaded for this review."}</p> : null}
          </div>
          <footer className="extract-pagination"><span>{data.matched ? `${offset + 1}–${Math.min(offset + data.limit, data.matched)} of ${data.matched.toLocaleString()}` : "0 records"}</span>
            <div><button className="ghost" disabled={!offset} onClick={() => { setOffset(Math.max(0, offset - 25)); setData(null); }}>Previous</button><button className="ghost" disabled={offset + 25 >= data.matched} onClick={() => { setOffset(offset + 25); setData(null); }}>Next</button></div>
          </footer>
        </>}
        <p className="data-caption">Retained database values; ratings are shown before calibration. Overall and mid-year evidence may occupy separate rows.{kind === "pdp" && cycle.excluded_pdp_count ? ` ${cycle.excluded_pdp_count} unmatched PDP employees were excluded at upload.` : ""}</p>
      </> : null}
    </> : null}
    {cell ? <CellDetail cell={cell} onClose={() => setCell(null)} /> : null}
    {filterColumn ? <ExtractColumnFilter key={filterColumn} cycleId={cycleId} kind={kind} column={filterColumn} query={query} filters={filters}
      onClose={() => setFilterColumn(null)} onApply={(values) => { const next = { ...filters }; if (!Array.isArray(values) || values.length) next[filterColumn] = values; else delete next[filterColumn]; applyFilters(next); }} /> : null}
  </section>;
}
