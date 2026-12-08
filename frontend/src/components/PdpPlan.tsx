import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ratingStatusLabel, sourceRatingLabel } from "../extractFields";
import { commentText } from "../richText";
import { scaleOf } from "../selectors";
import { RichComment } from "./RichComment";

type PlanTab = "performance" | "values" | "team" | "development" | "summary" | "midyear" | "other";

export function planGoalGroup(section?: string): PlanTab {
  switch (section?.trim().toLowerCase()) {
    case "my performance goals": return "performance";
    case "my values goal": return "values";
    case "my team goal":
    case "my leadership goal": return "team";
    case "my development goals": return "development";
    case "mid-year assessment": return "midyear";
    default: return "other";
  }
}

export interface PlanGoal {
  key: string;
  section: string;
  title: string;
  weight: string;
  rating: number | null;
  mgr: string | null;
  emp: string | null;
  metric?: string | null;
  category?: string | null;
  selfRating?: number | null;
  ratingStatus?: string;
  selfRatingStatus?: string;
  commentLabel?: string | null;
}

const tabs: { id: PlanTab; label: string; heading: string }[] = [
  { id: "summary", label: "Summary", heading: "Overall rating" },
  { id: "performance", label: "Performance", heading: "Performance goals" },
  { id: "values", label: "Values", heading: "Values goals" },
  { id: "team", label: "Team / Leadership", heading: "Team & leadership goals" },
  { id: "development", label: "Development", heading: "Development goals" },
  { id: "midyear", label: "Mid-year", heading: "Mid-year assessment" },
];

export function PdpPlan({ goals, summary, profile, yearControl, openSections, setOpenSections, rationaleRequired }: {
  goals: PlanGoal[];
  summary: ReactNode;
  profile?: ReactNode;
  yearControl?: ReactNode;
  calculated: number | null;
  imported: boolean;
  openSections: Record<string, boolean>;
  setOpenSections: (value: Record<string, boolean>) => void;
  rationaleRequired: boolean;
}) {
  const [active, setActive] = useState<PlanTab>("summary");
  const prefix = useId();
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const choices = goals.some((goal) => planGoalGroup(goal.section) === "other")
    ? [...tabs, { id: "other" as const, label: "Other", heading: "Other assessment evidence" }] : tabs;
  const visible = goals.filter((goal) => planGoalGroup(goal.section) === active);
  const allOpen = visible.length > 0 && visible.every((goal) => openSections[goal.key]);

  // A new moderation must never leave the required rationale hidden in another tab.
  useEffect(() => { if (rationaleRequired) setActive("summary"); }, [rationaleRequired]);
  useEffect(() => {
    if (!scroller.current || !panel.current || !header.current) return;
    const overlap = header.current.getBoundingClientRect().bottom - panel.current.getBoundingClientRect().top;
    if (overlap > 0) scroller.current.scrollTop = Math.max(0, scroller.current.scrollTop - overlap);
  }, [active]);

  function goalCard(goal: PlanGoal) {
    const scale = scaleOf(goal.rating);
    const open = !!openSections[goal.key];
    const evidenceId = `${prefix}-evidence-${goal.key}`;
    return <section className="pdp-goal" key={goal.key} data-open={open}>
      <button className="pdp-goal-toggle" aria-expanded={open} aria-controls={evidenceId}
        onClick={() => setOpenSections({ ...openSections, [goal.key]: !open })}>
        <span className="pdp-goal-rating" style={{ background: scale.color, color: scale.ink }}>{goal.rating ?? "—"}</span>
        <span className="pdp-goal-label">
          <span>{goal.title}</span>
          <small>{goal.weight} · {goal.rating == null ? ratingStatusLabel(goal.ratingStatus) : scale.label}
            {"selfRating" in goal ? <span className="pdp-goal-self" title="Employee self rating for this goal"> · Self {sourceRatingLabel(goal.selfRating, goal.selfRatingStatus)}</span> : null}</small>
        </span>
        <span className="pdp-goal-chevron" aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open ? <div className="pdp-goal-evidence" id={evidenceId}>
        {goal.metric ? <p>Success measure: {commentText(goal.metric)}</p> : null}
        {goal.category ? <p>Category: {commentText(goal.category)}</p> : null}
        {goal.ratingStatus && goal.rating == null ? <p>Rating status: {ratingStatusLabel(goal.ratingStatus)}</p> : null}
        {"selfRating" in goal ? <p>Employee self rating: {sourceRatingLabel(goal.selfRating, goal.selfRatingStatus)}</p> : null}
        <div className="pdp-comment"><span>{goal.commentLabel || "People leader comment"}</span><RichComment value={goal.mgr} /></div>
        <div className="pdp-comment pdp-comment-self"><span>Employee comment</span><RichComment value={goal.emp} fallback="No self assessment was submitted." /></div>
      </div> : null}
    </section>;
  }

  return <div className="pdp-plan" ref={scroller}>
    {profile ? <div className="pdp-profile-overview">{profile}</div> : null}
    <div className="pdp-plan-header" ref={header}>
      <div className="pdp-plan-caption"><h2>PDP plan</h2>{yearControl}</div>
      <div className="pdp-compact-tabs" role="tablist" aria-label="PDP plan sections">
        {choices.map((tab,index)=><button type="button" key={tab.id} role="tab" id={`${prefix}-tab-${tab.id}`} aria-selected={active===tab.id} aria-controls={`${prefix}-panel-${tab.id}`} tabIndex={active===tab.id?0:-1} onClick={()=>setActive(tab.id)} onKeyDown={event=>{
          const next=event.key==='Home'?0:event.key==='End'?choices.length-1:event.key==='ArrowRight'?(index+1)%choices.length:event.key==='ArrowLeft'?(index-1+choices.length)%choices.length:null;
          if(next!=null){event.preventDefault();setActive(choices[next].id);document.getElementById(`${prefix}-tab-${choices[next].id}`)?.focus();}
        }}>{tab.label}{tab.id==='summary'&&rationaleRequired?<span className="pdp-rationale-dot" aria-label="Rationale required"/>:null}</button>)}
      </div>
    </div>
    <div className="pdp-panel" role="tabpanel" ref={panel} id={`${prefix}-panel-${active}`}
      aria-label={choices.find(t=>t.id===active)?.label} tabIndex={0}>
      <div className="pdp-section-heading"><h3>{choices.find((tab) => tab.id === active)?.heading}</h3>
        {visible.length ? <button className="ghost" onClick={() => setOpenSections({ ...openSections,
          ...Object.fromEntries(visible.map((goal) => [goal.key, !allOpen])) })}>{allOpen ? "Collapse all" : "Expand all"}</button> : null}
      </div>
      {active === "summary" ? summary : null}
      {active === "summary" ? null : visible.length ? visible.map(goalCard) : <div className="pdp-empty">
        <strong>{active === "midyear" ? "No mid-year assessment supplied" : "No goals supplied"}</strong>
        <p>{active === "midyear" ? "The extract does not include a mid-year assessment for this employee." : "This section is empty in the employee’s PDP."}</p>
      </div>}
    </div>
    {choices.filter((tab) => tab.id !== active).map((tab) => <div key={tab.id} hidden role="tabpanel"
      id={`${prefix}-panel-${tab.id}`} aria-labelledby={`${prefix}-tab-${tab.id}`} />)}
  </div>;
}
