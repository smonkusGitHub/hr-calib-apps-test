import { useState } from "react";
import { ExpandableEvidence, RationaleTip } from "./RationaleFields";

export function RationaleHelper({ from, to, onDraft }: { from: number | null; to: number | null; onDraft: (text: string) => void }) {
  const [evidence, setEvidence] = useState("");
  return <details className="rationale-draft-helper"><summary>Draft from evidence</summary>
    <div className="rationale-helper-content">
    <div className="rationale-helper-heading"><span>Drafting assistant</span><RationaleTip text="Uses only your evidence and the selected ratings. No external AI service is used. Review the wording before saving." /></div>
    <ExpandableEvidence label="Evidence" ariaLabel="Evidence for rationale draft" placeholder="Observed result or behaviour, and the expected standard…" value={evidence} onChange={setEvidence} />
    <button className="ghost" disabled={!evidence.trim()} onClick={() => onDraft(`The rating was ${to == null ? "removed" : from == null ? `set to ${to}` : `adjusted ${to > from ? "upward" : to < from ? "downward" : ""} from ${from} to ${to}`} following calibration against the role expectations and rating definitions. Evidence: ${evidence.trim()}`)}>Use draft</button>
    </div>
  </details>;
}
