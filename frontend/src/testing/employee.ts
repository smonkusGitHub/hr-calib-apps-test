import type { Employee } from "../types";

export function employee(id: string, overrides: Partial<Employee> = {}): Employee {
  return { employee_id: id, employee_name: `Employee ${id}`, position_title: "Analyst", position_level: "L3", department: "Finance",
    reports_to: "Manager", dotted_line_to: null, employment_status: "Full time", tenure_years: 2, age: null, gender: null,
    rating_overall_current: 3, rating_overall_calibrated: 3, rating_overall_last_year: null, overall_summary_comments: null,
    rating_values: 3, comments_values: null, rating_team_leadership: 3, comments_team_leadership: null, rationale: "", objectives: [],
    initials: id, short_name: `Employee ${id}`, tenure_band: "1–3 years", depth: 2, depth_label: "2", self_overall: null,
    self_values: null, self_team: null, goals: [], evidence_loaded: false, review_cycle: "2026", can_calibrate: true, ...overrides };
}

export function withEvidence(id: string, rating = 3): Employee {
  return employee(id, { evidence_loaded: true, rating_overall_calibrated: rating, goals: [{ objective_name: `Goal ${id}`, section: "My Performance Goals", rating: 3,
    comments: `Complete evidence for ${id}`, self_comment: "Self evidence", metric: "Source metric", weight: 100 }] });
}
