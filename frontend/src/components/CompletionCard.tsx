import { useState, type ReactNode } from "react";
import { completionPct, completionSummary } from "../selectors";
import type { Employee } from "../types";

/**
 * PDP completion status for the Dashboard. Counts the population the Dashboard already uses (selected review
 * year, authorised scope, current view or session and filters) *before* review exclusions are removed, so the
 * denominator includes people with missing ratings. Names open as the Dashboard's usual expandable employee rows
 * (the same as the Movement and Performers lists). Opening a list or an employee never changes the filters.
 */
export function CompletionCard({ rows, reviewYear, renderPerson }: { rows: Employee[]; reviewYear: string | null; renderPerson: (e: Employee) => ReactNode }) {
  const s = completionSummary(rows);
  const total = s.total.length;
  const pct = (n: number) => { const p = completionPct(n, total); return p == null ? "" : ` (${p}%)`; };
  const self = new Set(s.selfComplete), official = new Set(s.officialComplete);
  const missingSelf = s.total.filter((e) => !self.has(e));
  const missingOfficial = s.total.filter((e) => !official.has(e));
  return <div className="panel panel-brand completion-card" aria-label="PDP completion status">
    <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>PDP completion status</h3>
    <p className="muted" style={{ margin: 0, fontSize: 11 }} data-testid="completion-denominator">
      Of {total} {total === 1 ? "employee" : "employees"} in this view{reviewYear ? ` for ${reviewYear}` : ""}, after the current filters. Missing ratings and review exclusions are included in this total.
    </p>
    <Figure label="Self rating complete" note="Calculated weighted self rating" value={`${s.selfComplete.length} of ${total}${pct(s.selfComplete.length)}`}
      listLabel="without a self rating" people={missingSelf} renderPerson={renderPerson} />
    <Figure label="Official overall rating complete" note="Reviewer's original overall rating; moderation not required" value={`${s.officialComplete.length} of ${total}${pct(s.officialComplete.length)}`}
      listLabel="without an official overall rating" people={missingOfficial} renderPerson={renderPerson} />
    <Figure label="In the rating distribution" note="Not excluded from review, with a rating (calibrated where moderated)" value={`${s.included.length}`}
      listLabel="in the distribution" people={s.included} renderPerson={renderPerson} />
    <Figure label="Excluded from the rating distribution" value={`${s.excluded.length}`} strong />
    <div className="completion-breakdown">
      {s.excludedByReason.map(({ reason, people }) => <Figure key={reason} label={`Review exclusion: ${reason}`} value={`${people.length}`}
        listLabel={`excluded for ${reason}`} people={people} renderPerson={renderPerson} nested />)}
      <Figure label="Missing rating" value={`${s.excludedMissingRating.length}`} listLabel="with a missing rating" people={s.excludedMissingRating} renderPerson={renderPerson} nested />
      <p className="muted completion-note">
        Each person is counted once: review exclusion first, then missing rating.
        {s.reviewExcludedAlsoMissing.length ? ` ${s.reviewExcludedAlsoMissing.length} excluded from review also have no rating.` : ""}
        {" "}In the distribution + excluded = {s.included.length + s.excluded.length} of {total}.
      </p>
    </div>
    {s.officialNotIncluded.length ? <Figure label="Official rating, but not in the distribution" note="Excluded from review, or rating cleared in moderation"
      value={`${s.officialNotIncluded.length}`} listLabel="with an official rating not in the distribution" people={s.officialNotIncluded} renderPerson={renderPerson} /> : null}
    {s.includedWithoutOfficial.length ? <Figure label="In the distribution without an official rating" note="Rated during moderation"
      value={`${s.includedWithoutOfficial.length}`} listLabel="rated during moderation" people={s.includedWithoutOfficial} renderPerson={renderPerson} /> : null}
  </div>;
}

function Figure({ label, note, value, people, listLabel, renderPerson, nested = false, strong = false }: {
  label: string; note?: string; value: string; people?: Employee[]; listLabel?: string; renderPerson?: (e: Employee) => ReactNode; nested?: boolean; strong?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sorted = people ? [...people].sort((a, b) => a.employee_name.localeCompare(b.employee_name) || a.employee_id.localeCompare(b.employee_id)) : [];
  return <div className={`completion-figure${nested ? " nested" : ""}`}>
    <div className="completion-figure-row">
      <span className="completion-label"><span style={{ fontWeight: strong ? 750 : 650 }}>{label}</span>{note ? <small className="muted">{note}</small> : null}</span>
      <span className="completion-value">{value}</span>
    </div>
    {people && people.length ? <button type="button" className="ghost completion-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Hide names" : `Show ${people.length} ${people.length === 1 ? "person" : "people"}`}<span className="sr-only"> {listLabel}</span>
    </button> : null}
    {open ? <div className="completion-names" role="list" aria-label={`People ${listLabel}`}>
      {sorted.map((e) => <div role="listitem" key={e.employee_id}>{renderPerson?.(e)}</div>)}
    </div> : null}
  </div>;
}
