export type View = "home" | "about" | "matrix" | "compare" | "curve" | "dashboard";
export type DashTab = "overview" | "movement" | "performers";
/** Comparison grouping. "direct_report" = each direct report of the hierarchy root heads a group with all their descendants. */
export type GroupField = "reports_to" | "department" | "position_level" | "direct_report" | "gender" | "location";
export type Dim = "Department" | "Manager" | "Function" | "Team" | "Location" | "Position level" | "Employment category" | "Gender" | "Role type" | "Tenure" | "Age band" | "Depth from CEO" | "Direct report and descendants";
export type FilterOp = "any" | "not" | "contains" | "blank" | "present" | "gte" | "lte" | "between";
export type MovementKey =
  | "breakthrough"
  | "noRating"
  | "fallingStar"
  | "emerging"
  | "liftedToPerforming"
  | "performing"
  | "sustainedHigh"
  | "naturalRegression"
  | "sustainedUnderperformer"
  | "declined";

export interface Objective {
  objective_name: string;
  rating: number | null;
  comments: string | null;
  self_comment: string | null;
  metric?: string | null;
  category?: string | null;
  weight?: number | null;
  self_rating?: number | null;
  section?: string;
  rating_status?: string;
  self_rating_status?: string;
  comment_label?: string | null;
  contributions?: { manager_comment: string | null; employee_comment: string | null }[];
}

export interface WorkforceDetails {
  cost_centre?: string | null;
  cost_centre_code?: string | null;
  email?: string | null;
}

export interface Employee {
  profile_fields?: Record<string, string | null>;
  review_excluded?: boolean;
  exclusion_reason?: string;
  exclusion_automatic?: boolean;
  rationale_reason?: string;
  email?: string | null;
  tenure_months?: number | null;
  tenure_as_of?: string | null;
  unadjusted_rating?: number | null;
  workforce_details?: WorkforceDetails | null;
  evidence_loaded?: boolean;
  employee_id: string;
  employee_name: string;
  position_title: string;
  position_level: string;
  department: string;
  reports_to: string;
  manager_employee_id?: string | null;
  dotted_line_to: string | null;
  employment_status: string;
  tenure_years: number | null;
  age: number | null;
  gender: string | null;
  rating_overall_current: number | null;
  rating_overall_calibrated: number | null;
  rating_overall_last_year: number | null;
  overall_summary_comments: string | null;
  overall_comment_label?: string | null;
  ancestor_ids?: string[];
  age_band?: string;
  leader_rating_last_year?: number | null;
  self_rating_last_year?: number | null;
  /** Last year's weighted self rating category (half-up rating rule; raw value above). */
  self_rating_last_year_rounded?: number | null;
  /** Prior-year category from the shared half-up rating rule; rating_overall_last_year keeps the raw score. */
  rating_last_year_category?: number | null;
  calculated_self_rating?: number | null;
  /** Weighted self rating category (half-up rating rule; raw value: calculated_self_rating). */
  self_rating_rounded?: number | null;
  self_rating_overall?: number | null;
  official_rating_overall?: number | null;
  rating_values: number | null;
  comments_values: string | null;
  rating_team_leadership: number | null;
  comments_team_leadership: string | null;
  rationale: string;
  objectives: Objective[];
  initials: string;
  short_name: string;
  tenure_band: string;
  depth: number;
  depth_label: string;
  self_overall: string | null;
  self_values: string | null;
  self_team: string | null;
  function?: string | null;
  team?: string | null;
  location?: string | null;
  employment_category?: string | null;
  fte?: string | null;
  review_cycle?: string | null;
  previous_cycle?: string | null;
  historical_pdp?: {cycle:string;overall:number|null;calculated:number|null;self_weighted:number|null;self_weighted_rounded?:number|null;reviewer_comment:string|null;employee_comment:string|null;goals:Objective[]} | null;
  goals?: Objective[] | null;
  source_rating_status?: string;
  calculated_rating?: number | null;
  /** Workforce OLT flag for this individual (1 = OLT). Never inherited; never grants access. */
  olt?: boolean;
  review_required?: boolean;
  can_calibrate?: boolean;
  can_manage_review?: boolean;
  start_date?: string | null;
  contract_end_date?: string | null;
  position_id?: string | null;
  manager_position_id?: string | null;
  reportable_fte?: string | null;
}

export interface FilterRow {
  id: string;
  field: string;
  op: FilterOp;
  values: string[];
}

export interface ScalePoint {
  v: number;
  label: string;
  color: string;
  /** Text/icon colour on solid `color` fills (yellow needs navy). */
  ink: string;
  soft: string;
  def: string;
  practice: string;
}

export interface FilterField {
  key: string;
  label: string;
  short: string;
  options: { v: string; l: string }[];
}
export type CalibrationSession = { id: string; name: string; manager_employee_id: string; revision: number; cycle_id?: string | null; team_current?: boolean; can_remove?: boolean; can_prepare?: boolean };
