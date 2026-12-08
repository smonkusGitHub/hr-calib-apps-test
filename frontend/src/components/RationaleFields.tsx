import { useId, useLayoutEffect, useRef, useState } from "react";

export function RationaleTip({ text }: { text: string }) {
  const id = useId();
  return <span className="rationale-tip"><button type="button" aria-label="More information" aria-describedby={id}>i</button><span id={id} role="tooltip">{text}</span></span>;
}

export function ExpandableEvidence({ label, ariaLabel, value, onChange, placeholder }: { label: string; ariaLabel: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  const [expanded, setExpanded] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(expanded ? 320 : 144, Math.max(expanded ? 200 : 76, node.scrollHeight))}px`;
  }, [value, expanded]);
  return <div className={`rationale-field${expanded ? " is-expanded" : ""}`}>
    <div className="rationale-field-label"><label htmlFor={id}>{label}</label><button type="button" title={expanded ? "Collapse text box" : "Expand text box"} aria-label={`${expanded ? "Collapse" : "Expand"} ${label.toLowerCase()}`} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>{expanded ? "↙" : "↗"}</button></div>
    <textarea id={id} ref={field} spellCheck lang="en-AU" aria-label={ariaLabel} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
  </div>;
}
