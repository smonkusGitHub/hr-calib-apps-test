import { useEffect, useId, useRef, useState } from "react";

export type SessionCandidate = {
  relative_depth?: number;
  employee_id: string;
  employee_name: string;
  position_title?: string;
  department?: string;
  descendant_count?: number;
  visible_descendant_count?: number;
  hidden: boolean;
  selected?: boolean;
  hide_self?: boolean;
  hide_team?: boolean;
  team_hidden_count?: number;
  inherited_hidden?: boolean;
};

function details(employee: SessionCandidate) {
  return [employee.employee_id, employee.position_title, employee.department].filter(Boolean).join(" · ");
}

export function SessionPreparation({ name, candidates, busy, onSave, onClose, embedded = false }: {
  name: string;
  candidates: SessionCandidate[];
  busy: boolean;
  onSave: (employee: SessionCandidate, hideSelf: boolean, hideTeam: boolean, remove?: boolean) => Promise<boolean>;
  onClose: () => void;
  embedded?: boolean;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [browsing, setBrowsing] = useState(false);
  const [depth, setDepth] = useState("1");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<{ id: string; self: boolean; team: boolean } | null>(null);
  const focusTarget = useRef<HTMLElement | null>(null);
  const hidden = candidates.filter((employee) => employee.hidden);
  const saved = candidates.filter((employee) => employee.selected ?? employee.hidden);
  const available = candidates.filter((employee) => !(employee.selected ?? employee.hidden));
  const selected = available.find((employee) => employee.employee_id === selectedId);
  const search = query.trim().toLocaleLowerCase();
  const matches = available.filter(employee => depth === "all" || String(employee.relative_depth ?? 1) === depth).filter(employee => !search || `${employee.employee_name} ${details(employee)}`.toLocaleLowerCase().includes(search));
  const results = matches.slice(0, 8);
  const expanded = open && (Boolean(search) || browsing) && !selected;
  const activeIndex = Math.min(highlighted, Math.max(0, results.length - 1));

  useEffect(() => {
    if (!busy && focusTarget.current) {
      (focusTarget.current.isConnected ? focusTarget.current : input.current)?.focus();
      focusTarget.current = null;
    }
  }, [busy, message]);
  useEffect(() => {
    if (expanded) document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView?.({ block: "nearest" });
  }, [expanded, activeIndex, listId]);

  function select(employee: SessionCandidate) {
    setSelectedId(employee.employee_id); setQuery(employee.employee_name); setOpen(false);
    input.current?.focus();
  }

  async function add(employee: SessionCandidate) {
    if (await onSave(employee, true, false)) {
      setMessage(`${employee.employee_name} (${employee.employee_id}) added. Choose Self or Team in the list below.`);
      setSelectedId(null); setQuery(""); setOpen(false); setHighlighted(0);
      focusTarget.current = input.current;
    }
  }

  async function update(employee: SessionCandidate, hideSelf: boolean, hideTeam: boolean, target: HTMLElement, remove = false) {
    setPending({ id: employee.employee_id, self: hideSelf, team: hideTeam });
    try {
      if (await onSave(employee, hideSelf, hideTeam, remove)) {
        focusTarget.current = remove ? input.current : target;
        setMessage(`${employee.employee_name} (${employee.employee_id}): ${remove ? "selection removed. Other exclusions still apply" : `Self ${hideSelf ? "hidden" : "off"}; Team ${hideTeam ? "hidden" : "off"}`}.`);
      }
    } finally { setPending(null); }
  }

  return <section className="card session-preparation">
    <div className="loaded-heading">
      <div><span className="section-kicker">Employee visibility</span><h2>{name}</h2></div>
      {!embedded ? <button className="ghost" disabled={busy} onClick={onClose}>Return to calibration</button> : null}
    </div>
    <p>Find an employee and click Add. Adjust Self and Team in the saved list below; changes are saved automatically.</p>
    <label>Reporting depth from this view’s manager<select className="select" value={depth} onChange={e => { setDepth(e.target.value); setBrowsing(true); setOpen(true); setSelectedId(null); }}><option value="1">Direct reports — one level down</option><option value="2">Two levels down</option><option value="all">All reporting levels</option></select></label>
    <button className="ghost" onClick={() => { setBrowsing(true); setOpen(true); }}>Browse matching team members</button>
    <form className="session-search-form" onSubmit={(event) => { event.preventDefault(); if (selected && !busy) void add(selected); }}>
      <div className="session-search-field" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}>
        <label htmlFor={`${listId}-search`}>Find an employee</label>
        <div className="session-search-input">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
          <input ref={input} autoFocus id={`${listId}-search`} role="combobox" autoComplete="off"
            aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId}
            aria-activedescendant={expanded && results.length ? `${listId}-${activeIndex}` : undefined}
            aria-describedby={`${listId}-hint`} placeholder="Search name, employee ID or role" value={query} disabled={busy}
            onFocus={() => setOpen(true)} onChange={(event) => {
              setQuery(event.target.value); setSelectedId(null); setHighlighted(0); setOpen(true); setMessage("");
            }} onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
              else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length && !selected) {
                event.preventDefault(); setOpen(true);
                setHighlighted((index) => !expanded ? 0 : (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
              } else if (event.key === "Enter" && expanded && results.length) {
                event.preventDefault(); select(results[activeIndex]);
              }
            }} />
          {query ? <button type="button" className="session-search-clear" aria-label="Clear employee search" disabled={busy} onClick={() => {
            setQuery(""); setSelectedId(null); setOpen(false); input.current?.focus();
          }}>×</button> : null}
        </div>
        {expanded ? <div className="session-search-dropdown">
          <ul id={listId} role="listbox" aria-label="Matching employees">
            {results.map((employee, index) => <li id={`${listId}-${index}`} key={employee.employee_id} role="option"
              aria-selected={index === activeIndex} className={index === activeIndex ? "highlighted" : ""}
              onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setHighlighted(index)} onClick={() => select(employee)}>
              <strong>{employee.employee_name}</strong><span>{details(employee)}{employee.hidden ? " · Hidden by another team" : ""}</span>
            </li>)}
          </ul>
          <p role="status">{!matches.length ? "No matching employees available to hide." : matches.length > results.length ? `${matches.length} matches. Showing ${results.length}; keep typing to narrow your search.` : `${matches.length} ${matches.length === 1 ? "match" : "matches"}`}</p>
        </div> : null}
        <p id={`${listId}-hint`} className="session-search-hint">{selected ? details(selected) : "Search within this session’s authorised team."}</p>
      </div>
      <button className="primary session-save" type="submit" disabled={busy || !selected}>{busy ? "Updating…" : "Add"}</button>
    </form>
    <p className="session-save-status" role="status">{message}</p>
    <div className="session-hidden-heading"><h3>Session exclusions <span>{hidden.length} hidden</span></h3><p>Self hides this employee. Team hides all descendants. Other saved exclusions remain in effect when you uncheck a box.</p></div>
    {!saved.length ? <div className="session-hidden-empty">No saved exclusions. Search above to add someone.</div> : <ul className="session-hidden-list" aria-label="Hidden employees">
      {saved.map((employee) => {
        const updating = pending?.id === employee.employee_id;
        const self = updating ? pending.self : employee.hide_self ?? employee.hidden;
        const team = updating ? pending.team : employee.hide_team ?? false;
        const partial = !updating && team && (employee.team_hidden_count || 0) < (employee.descendant_count || 0);
        return <li key={employee.employee_id} data-exclusion-id={employee.employee_id}>
          <div className="session-selected-person"><strong>{employee.employee_name}</strong><span>{details(employee)}</span>
            {employee.inherited_hidden ? <span className="session-inherited">Employee also hidden by another team</span> : null}
            {partial ? <span>Team partly hidden: {employee.team_hidden_count} of {employee.descendant_count} descendants</span> : null}
            {!self && !team && !employee.hidden ? <span>Visible in this session</span> : null}
            {updating ? <span role="status">Updating choices…</span> : null}
          </div>
          <div className="session-hide-options" role="group" aria-label={`Exclusions for ${employee.employee_name} (${employee.employee_id})`}>
            <label><input type="checkbox" checked={self} disabled={busy} aria-label={`Self: ${employee.employee_name} (${employee.employee_id})`}
              onChange={(event) => void update(employee, event.target.checked, team, event.target)} /> Self</label>
            <label><input type="checkbox" checked={team} ref={(node) => { if (node) node.indeterminate = partial; }} aria-checked={partial ? "mixed" : team}
              disabled={busy || (!(employee.descendant_count || 0) && !team)} aria-label={`Team: ${employee.employee_name} (${employee.employee_id})`}
              onChange={(event) => void update(employee, self, event.target.checked, event.target)} /> Team <span>({team && !updating ? employee.team_hidden_count || 0 : employee.descendant_count || 0})</span></label>
          </div>
          <button className="ghost" disabled={busy} onClick={(event) => void update(employee, false, false, event.currentTarget, true)} aria-label={`Remove ${employee.employee_name} (${employee.employee_id}) exclusion`}>Remove</button>
        </li>;
      })}
    </ul>}
    <p className="session-preparation-note">Open calibration before presenting: hidden names are visible here.</p>
  </section>;
}
