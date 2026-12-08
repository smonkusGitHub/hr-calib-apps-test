import type { CurrentUser } from "../AuthGate";
import { ownScopeExplanation, type Scope } from "../scope";

export function EmptyCalibration({ role, session, hasData, onCurrent, onConfigure, scope }: {
  role: CurrentUser["role"]; session: boolean; hasData: boolean; onCurrent: () => void; onConfigure?: () => void; scope?: Scope;
}) {
  // A specific, server-computed reason (missing mapping, no grants, no reports) when one applies.
  const reason = !session && hasData && scope && role !== "administrator" ? ownScopeExplanation(scope.status) : null;
  const title = session ? "No employees in this session" : !hasData ? "Your organisation data is not loaded yet" : role === "hr_partner" ? "Your team access needs to be assigned" : "No employees available in your view";
  const detail = session ? "This session only shows employees in its team who are authorised for your account. Employees hidden for the session are excluded."
    : !hasData ? "An administrator needs to review and load the Workforce and PDP extracts before calibration can begin."
    : reason ? reason
    : role === "hr_partner" ? "Ask an administrator to check your assigned manager teams in Configure → Access. Uploading data does not grant access to additional teams."
    : role === "manager" ? "Ask an administrator to check that your account is linked to the correct employee and that Workforce contains your reporting lines."
    : "Open Configure → Data to check that the extracts have been loaded into the current organisation. Reviewing an upload does not load it.";
  return <section className="card calibration-empty" aria-label="Calibration unavailable">
    <span className="empty-people-icon" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none"><circle cx="9" cy="7" r="3" stroke="currentColor" strokeWidth="1.5"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></span>
    <h2>{title}</h2><p>{detail}</p>
    {session ? <button className="primary" onClick={onCurrent}>View my authorised teams</button> : onConfigure ? <button className="primary" onClick={onConfigure}>Check shared data</button> : null}
  </section>;
}
