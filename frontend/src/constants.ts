import type { FilterField, ScalePoint } from "./types";

export const SCALE: ScalePoint[] = [
  {
    v: 1,
    label: "Underperforming",
    color: "#7B868C",
    ink: "#ffffff",
    soft: "#F1F3F4",
    def: "Behaviours and/or results fall short of expectations.",
    practice: "Requires coaching, development and performance management support to deliver goals.",
  },
  {
    v: 2,
    label: "Varying",
    color: "#090D46",
    ink: "#ffffff",
    soft: "#EEF0F7",
    def: "Performance does not consistently meet expectations in one or more critical areas.",
    practice: "Performance meets baseline standards but varies across some deliverables.",
  },
  {
    v: 3,
    label: "Performing",
    color: "#0A5CC7",
    ink: "#ffffff",
    soft: "#EAF0FB",
    def: "Reliably delivers on expectations and performance is consistent in impact.",
    practice: "Delivers on goals and outcomes to a good standard.",
  },
  {
    v: 4,
    label: "Advancing",
    color: "#FFDD00",
    ink: "#090D46",
    soft: "#FFF8CC",
    def: "Delivers strong results and often contributes beyond required outcomes.",
    practice: "Sometimes exceeds target expectations and/or achieves stretch outcomes.",
  },
  {
    v: 5,
    label: "Role modelling",
    color: "#712B90",
    ink: "#ffffff",
    soft: "#F3ECF6",
    def: "Consistently outperforms and redefines what is possible.",
    practice: "Consistently exceeds outcomes and delivers measurable impact across team and the organisation.",
  },
];

export const TARGETS: Record<string, number[]> = {
  "Standard 5 / 15 / 60 / 15 / 5": [5, 15, 60, 15, 5],
  "Stretch 5 / 10 / 55 / 25 / 5": [5, 10, 55, 25, 5],
  "Flat 10 / 20 / 40 / 20 / 10": [10, 20, 40, 20, 10],
};

export const DEFAULT_TARGET = "Standard 5 / 15 / 60 / 15 / 5";
/** CPA brand-led chart palette: Blue, Yellow, then supporting brand colours. */
export const CAT_COLORS = ["#0A5CC7", "#FFDD00", "#712B90", "#00BAB5", "#090D46", "#F59419", "#7B868C"];
export const DIMS = ["Department", "Manager", "Function", "Team", "Location", "Position level", "Employment category", "Role type", "Gender", "Age band", "Tenure", "Depth from CEO", "Direct report and descendants"] as const;
export const PILLS_PER_CELL = 6;

export const MISSING_DATA = {
  label: "Missing data",
  color: "#7B868C",
  ink: "#ffffff",
  soft: "#F1F3F4",
  def: "No end of year rating has been submitted for these employees.",
  practice: "Follow up with the people leader before the function calibration session. Move employees outside this review to New in role / LOA / other.",
};

/** Per-rating in-practice guidance shown on the Definitions modal (Values / Team / Leadership / Performance). */
export const DEFINITION_PRACTICE: Record<number, { values: string; team: string; leadership: string; performance: string }> = {
  1: {
    values: "Rarely demonstrates the CPA Australia Way values in decision-making or interactions.",
    team: "Does not effectively participate in team activities or detracts from team culture.",
    leadership: "Does not effectively display leadership behaviours or critical leadership practices.",
    performance: "Requires coaching, development and performance management support to deliver goals.",
  },
  2: {
    values: "Demonstrates some understanding of the values, or only applies them when prompted.",
    team: "Participates in team activities but contribution is inconsistent.",
    leadership: "Is inconsistent in applying leadership behaviours and critical practices.",
    performance: "Meets baseline standards but performance varies across some deliverables.",
  },
  3: {
    values: "Consistently demonstrates the CPA Australia Way values across daily work and interactions.",
    team: "Actively contributes to team outcomes and supportive behaviours.",
    leadership: "Consistently demonstrates effective leadership behaviours and practices.",
    performance: "Delivers on goals and outcomes to a good standard and takes initiative to improve.",
  },
  4: {
    values: "Demonstrates strong alignment to the values and supports others to do the same.",
    team: "Positively influences team culture and ways of working and helps others to do the same.",
    leadership: "Actively works across boundaries to improve shared leadership behaviours and practices.",
    performance: "Sometimes exceeds target expectations and achieves stretch outcomes.",
  },
  5: {
    values: "Embodies and champions the values, inspiring others through actions.",
    team: "Leads efforts to improve team culture and ways of working.",
    leadership: "Seeks out opportunities to shape leadership practices to maximise organisational performance.",
    performance: "Consistently exceeds outcomes and delivers measurable impact across the team and organisation.",
  },
};

export const GOAL_WEIGHTS = [
  { key: "values", label: "Values goal", pct: "25%", blurb: "How you live the CPA Australia Way." },
  { key: "team", label: "Team or leadership goal", pct: "25%", blurb: "Shared behaviours enabling collective impact." },
  { key: "performance", label: "Performance objectives", pct: "50%", blurb: "The four objectives and the impact delivered." },
] as const;

/** Filters shown first, in this order; every other filter follows alphabetically by label.
 * Dotted line manager is deliberately not offered (the stored field is kept). */
export const PRIORITY_FILTERS = ["depth", "function", "department", "position_level", "manager_descendants", "reports_to", "location", "rating_overall_current"] as const;

export const FILTER_FIELDS: FilterField[] = [
  ...Object.entries({ first_name: "First name", last_name: "Last name", cost_centre: "Cost centre", cost_centre_code: "Cost centre code", rating_values: "Values rating", rating_team_leadership: "Team / leadership rating", self_rating_overall: "Year-end self rating", rationale: "Calibration rationale", review_cycle: "Review cycle", previous_cycle: "Comparison cycle", employee_id: "Employee ID", employee_name: "Name", position_title: "Position title", position_id: "Position ID", email: "Email", start_date: "Start date", contract_end_date: "Contract end date", tenure_years: "Tenure years", fte: "FTE", reportable_fte: "Reportable FTE", age: "Age", manager_position_id: "Manager position ID", rating_overall_current: "Overall reviewer rating", rating_overall_calibrated: "Calibrated rating", rating_overall_last_year: "Comparison rating", calculated_rating: "Leader calculated rating", unadjusted_rating: "Unadjusted rating", review_excluded: "Review eligibility", exclusion_reason: "Exclusion reason", olt: "OLT" }).map(([key, label]) => ({ key, label, short: label, options: [] })),
  // Stable employee IDs; includes everyone below the chosen manager at every level (hierarchy.ts).
  { key: "manager_descendants", label: "Manager plus descendants", short: "Team of", options: [] },
  { key: "age_band", label: "Age band", short: "Age", options: [] },
  { key: "function", label: "Function", short: "Function", options: [] },
  { key: "team", label: "Team", short: "Team", options: [] },
  { key: "location", label: "Location", short: "Location", options: [] },
  { key: "employment_category", label: "Employment category", short: "Category", options: [] },
  {
    key: "department",
    label: "Department",
    short: "Department",
    options: [
      { v: "Finance", l: "Finance" },
      { v: "IT", l: "IT" },
      { v: "Member Services", l: "Member Services" },
    ],
  },
  {
    key: "depth",
    label: "Depth from CEO",
    short: "Depth",
    options: [
      { v: "1", l: "1" },
      { v: "2", l: "2" },
      { v: "3", l: "3" },
      { v: "4+", l: "4+" },
    ],
  },
  {
    key: "gender",
    label: "Gender",
    short: "Gender",
    options: [
      { v: "Female", l: "Female" },
      { v: "Male", l: "Male" },
      { v: "Non-binary", l: "Non-binary" },
    ],
  },
  {
    key: "position_level",
    label: "Position level",
    short: "Level",
    options: [
      { v: "Level 2", l: "Level 2" },
      { v: "Level 3", l: "Level 3" },
      { v: "Level 4", l: "Level 4" },
      { v: "Level 5", l: "Level 5" },
    ],
  },
  {
    key: "reports_to",
    label: "Manager",
    short: "Manager",
    options: [
      { v: "Sarah Jenkins", l: "Sarah Jenkins" },
      { v: "David Chen", l: "David Chen" },
      { v: "Elena Rossi", l: "Elena Rossi" },
    ],
  },
  {
    key: "employment_status",
    label: "Role type",
    short: "Role type",
    options: [
      { v: "Full-time", l: "Full-time" },
      { v: "Part-time", l: "Part-time" },
    ],
  },
  {
    key: "tenure",
    label: "Tenure",
    short: "Tenure",
    options: [
      { v: "Under 2 years", l: "Under 2 years" },
      { v: "2 to 5 years", l: "2 to 5 years" },
      { v: "5 to 8 years", l: "5 to 8 years" },
      { v: "8 years or more", l: "8 years or more" },
    ],
  },
];

export const EXCLUDED = { label: "New in role / LOA / other", color: "#23864B", ink: "#ffffff", soft: "#E9F6ED", def: "Excluded from this review and its metrics.", practice: "Move people here when this review does not apply. Their ratings and evidence are retained. Move back to a rating to include them again." };
