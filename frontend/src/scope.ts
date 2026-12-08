// Server-computed explanation of an account's employee scope (GET /api/me, /api/admin/users).
// It never widens access: the server has already applied the policy.
export type ScopeStatus =
  | "ok" | "no_data" | "no_employee_mapping" | "mapped_employee_not_current"
  | "no_team_grants" | "no_reports" | "grants_have_no_current_employees";
export type Scope = { status: ScopeStatus; employee_count: number };

const people = (count: number) => `${count} ${count === 1 ? "employee" : "employees"}`;

export function scopeExplanation(status: ScopeStatus | "inactive", role: string, count: number): string {
  switch (status) {
    case "ok": return role === "administrator" ? `Sees all ${people(count)} currently loaded.` : `Sees ${people(count)} in their authorised teams.`;
    case "no_data": return "No employee data is loaded yet.";
    case "no_employee_mapping": return "Not linked to an employee record, so no team can be shown. Link the account to the person's own employee record.";
    case "mapped_employee_not_current": return "Linked to an employee who is not in the current Workforce extract. Check the link after the latest upload.";
    case "no_team_grants": return "No manager teams have been granted, so no employees are shown.";
    case "no_reports": return "Linked employee has no current reporting lines in Workforce, so there is nobody to show.";
    case "grants_have_no_current_employees": return "Granted teams have no current employees in the latest upload.";
    case "inactive": return "Deactivated.";
  }
}

// Wording for the signed-in person themselves; null when nothing is wrong with their setup.
export function ownScopeExplanation(status: ScopeStatus): string | null {
  const ask = " Ask an administrator to check your account in Configure → Access.";
  switch (status) {
    case "no_employee_mapping": return "Your account is not linked to your employee record, so no team can be shown." + ask;
    case "mapped_employee_not_current": return "Your account is linked to an employee record that is not in the current Workforce extract." + ask;
    case "no_team_grants": return "No manager teams have been granted to your account yet. Uploading data does not grant access to teams." + ask;
    case "no_reports": return "The current Workforce extract shows nobody reporting to you, so there is nobody to calibrate." + ask;
    case "grants_have_no_current_employees": return "The teams granted to you have no current employees in the latest upload." + ask;
    default: return null;
  }
}
