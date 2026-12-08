import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";

type Choice = { value: string; label: string };
export function ChoiceMenu({ label, value, options, onChange, placeholder = "Choose…", searchable = false, disabled = false }: {
  label: string; value: string; options: Choice[]; onChange: (value: string) => void; placeholder?: string; searchable?: boolean; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const visible = options.filter(o => o.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const selected = options.find(o => o.value === value);
  const close = () => { setOpen(false); setQuery(""); };
  const choose = (next: string) => { onChange(next); close(); trigger.current?.focus(); };
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      if (!trigger.current || !popover.current) return;
      const rect = trigger.current.getBoundingClientRect();
      const menu = popover.current;
      const gap = 6, edge = 8;
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - edge * 2);
      const below = Math.max(0, window.innerHeight - rect.bottom - gap - edge);
      const above = Math.max(0, rect.top - gap - edge);
      const upward = below < 280 && above > below;
      menu.style.width = `${width}px`;
      menu.style.maxHeight = `${Math.min(320, upward ? above : below)}px`;
      menu.style.left = `${Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge))}px`;
      menu.style.top = `${upward ? Math.max(edge, rect.top - gap - menu.getBoundingClientRect().height) : rect.bottom + gap}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    if (popover.current) observer?.observe(popover.current);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); observer?.disconnect(); };
  }, [open, query]);
  useEffect(() => { if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: "nearest" }); }, [active, open, id]);
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !popover.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div className="choice-menu" ref={root} onKeyDown={e => {
    if (e.key === "Escape" && open) { e.stopPropagation(); close(); trigger.current?.focus(); }
    else if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); if (!open) { setOpen(true); setActive(0); } else setActive(i => (i + (e.key === "ArrowDown" ? 1 : -1) + visible.length) % Math.max(visible.length, 1)); }
    else if (e.key === "Enter" && open && visible[active]) { e.preventDefault(); e.stopPropagation(); choose(visible[active].value); }
    else if (e.key === "Tab") close();
  }}>
    <button ref={trigger} type="button" className="choice-trigger" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => { setOpen(!open); setQuery(""); setActive(0); }}>
      <span className={!selected ? "muted" : undefined}>{selected?.label || placeholder}</span><span aria-hidden="true">⌄</span>
    </button>
    {open ? createPortal(<div ref={popover} className="choice-popover" onPointerDown={e => e.stopPropagation()}>
      {searchable ? <input ref={search} className="choice-search" type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder="Search…" value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} aria-controls={id} aria-activedescendant={visible[active] ? `${id}-${active}` : undefined} /> : null}
      <div id={id} role="listbox" aria-label={`${label} options`} className="choice-options">
        {visible.map((option, index) => <button type="button" id={`${id}-${index}`} role="option" aria-selected={value === option.value} tabIndex={-1} key={option.value} className={index === active ? "is-active" : ""} onPointerMove={() => setActive(index)} onClick={() => choose(option.value)}><span>{option.label}</span>{value === option.value ? <span aria-hidden="true">✓</span> : null}</button>)}
        {!visible.length ? <p className="muted">No matches</p> : null}
      </div>
    </div>, document.body) : null}
  </div>;
}
