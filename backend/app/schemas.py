from datetime import datetime

from pydantic import BaseModel, Field


class ObjectiveOut(BaseModel):
    objective_name: str
    rating: float | None
    comments: str | None
    self_comment: str | None = None
    metric: str | None = None
    category: str | None = None
    weight: float | None = None
    self_rating: float | None = None
    section: str | None = None
    rating_status: str | None = None
    self_rating_status: str | None = None
    comment_label: str | None = None
    contributions: list[dict] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class HistoricalPdp(BaseModel):
    cycle: str
    overall: float | None = None
    calculated: float | None = None
    self_weighted: float | None = None
    self_weighted_rounded: int | None = None
    reviewer_comment: str | None = None
    employee_comment: str | None = None
    goals: list[ObjectiveOut] = Field(default_factory=list)


class WorkforceDetails(BaseModel):
    # Birth date, pay and login email are intentionally absent: restricted fields never reach the browser.
    cost_centre: str | None = None
    cost_centre_code: str | None = None
    email: str | None = None


class EmployeeOut(BaseModel):
    profile_fields: dict[str, str | None] = Field(default_factory=dict)
    review_excluded: bool = False
    exclusion_reason: str = ""
    exclusion_automatic: bool = False
    rationale_reason: str = ""
    email: str | None = None
    olt: bool = False
    tenure_months: int | None = None
    tenure_as_of: str | None = None
    unadjusted_rating: float | None = None
    employee_id: str
    employee_name: str
    position_title: str
    position_level: str
    department: str
    reports_to: str
    manager_employee_id: str | None = None
    dotted_line_to: str | None
    employment_status: str
    tenure_years: float | None
    age: int | None
    gender: str | None
    rating_overall_current: float | None
    rating_overall_calibrated: float | None
    rating_overall_last_year: float | None
    overall_summary_comments: str | None
    overall_comment_label: str | None = None
    ancestor_ids: list[str] = Field(default_factory=list)
    age_band: str = "Not supplied"
    leader_rating_last_year: float | None = None
    self_rating_last_year: float | None = None
    self_rating_last_year_rounded: int | None = None
    # Prior-year category from the shared .8 rule; rating_overall_last_year keeps the raw score.
    rating_last_year_category: int | None = None
    calculated_self_rating: float | None = None
    self_rating_rounded: int | None = None
    self_rating_overall: float | None = None
    official_rating_overall: float | None = None
    rating_values: float | None
    comments_values: str | None
    rating_team_leadership: float | None
    comments_team_leadership: str | None
    rationale: str
    objectives: list[ObjectiveOut]
    initials: str
    short_name: str
    tenure_band: str
    depth: int
    depth_label: str
    self_overall: str | None
    self_values: str | None
    self_team: str | None
    updated_at: datetime | None = None
    function: str | None = None
    team: str | None = None
    location: str | None = None
    employment_category: str | None = None
    fte: str | None = None
    review_cycle: str | None = None
    goals: list[ObjectiveOut] | None = None
    source_rating_status: str | None = None
    calculated_rating: float | None = None
    review_required: bool = False
    can_calibrate: bool = True
    can_manage_review: bool = True
    previous_cycle: str | None = None
    historical_pdp: HistoricalPdp | None = None
    start_date: str | None = None
    contract_end_date: str | None = None
    position_id: str | None = None
    manager_position_id: str | None = None
    reportable_fte: str | None = None
    evidence_loaded: bool = True
    workforce_details: WorkforceDetails | None = None


class CalibrationUpdate(BaseModel):
    include_in_review: bool = False
    calibrated_rating: int | None = Field(default=None)
    rationale: str | None = None
    rationale_reason: str | None = Field(default=None, max_length=60)


class MovementCounts(BaseModel):
    breakthrough: int = 0
    fallingStar: int = 0
    emerging: int
    liftedToPerforming: int = 0
    performing: int
    sustainedHigh: int
    naturalRegression: int
    sustainedUnderperformer: int = 0
    declined: int


class MovementSummary(BaseModel):
    noRating: int = 0
    compared: int = 0
    rated: int
    total: int
    counts: MovementCounts
    pct: dict[str, float]
    verdict: str


class HealthOut(BaseModel):
    status: str
    database: str
    employee_count: int


class ActivityEntryOut(BaseModel):
    actor: str
    actor_id: str | None = None
    action: str
    target: str
    target_label: str
    created_at: str
    detail: dict = Field(default_factory=dict)


class ComparisonGroup(BaseModel):
    """A Comparison column: a direct report of an effective team root, by stable ID and name only."""
    head_id: str
    name: str
    hidden: bool          # the head's own record is not shown (hidden in the saved view, or the viewer's own)
    is_root: bool = False  # an administrator's top-level root grouping their own record


class ComparisonGroupsOut(BaseModel):
    groups: list[ComparisonGroup]
    members: dict[str, str]   # visible employee ID -> head ID
