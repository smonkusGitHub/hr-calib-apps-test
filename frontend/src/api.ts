import type { ComparisonGroups } from "./hierarchy";
import type { Employee } from "./types";

/** Returns the access token (never the ID token) for the API. `forceRefresh` skips any cached token. */
export type TokenProvider = (options?: { forceRefresh?: boolean }) => Promise<string>;

/** 403: signed in, but not allowed. Distinct from a 401 so the UI can say so plainly. */
export class AccessDeniedError extends Error {
  readonly status = 403;
  constructor(message: string) { super(message); this.name = "AccessDeniedError"; }
}

/** 401 that a silent token refresh could not fix; a redirect sign-in has been started. */
export class SessionExpiredError extends Error {
  constructor() { super("Your session has expired. Redirecting you to sign in…"); this.name = "SessionExpiredError"; }
}

let accessToken: TokenProvider | null = null;
let reauthenticate: (() => void | Promise<void>) | null = null;
let reauthStarted = false;

export function setTokenProvider(provider: TokenProvider | null) {
  accessToken = provider;
  reauthStarted = false;
}

/** Registers how to start a redirect sign-in. Only real Microsoft sign-in sets this; prototype mode never does. */
export function setReauthHandler(handler: (() => void | Promise<void>) | null) {
  reauthenticate = handler;
}

// A persistent 401 (wrong client ID, audience or tenant, clock skew) would otherwise bounce
// between this app and Entra forever. A page load resets module state, so remember in the tab.
export const REAUTH_STORAGE_NAME = "calib.reauthAt";
const REAUTH_WINDOW_MS = 120_000;

function requireSignIn(): never {
  // Several in-flight requests can fail together; start only one redirect.
  if (!reauthStarted && reauthenticate) {
    let last = 0;
    try { last = Number(sessionStorage.getItem(REAUTH_STORAGE_NAME) || 0); } catch { /* storage unavailable: no loop guard */ }
    if (Date.now() - last < REAUTH_WINDOW_MS) {
      throw new Error("Sign-in succeeded but the server rejected your token. Contact your administrator.");
    }
    try { sessionStorage.setItem(REAUTH_STORAGE_NAME, String(Date.now())); } catch { /* storage unavailable */ }
    reauthStarted = true;
    Promise.resolve(reauthenticate()).catch(() => { reauthStarted = false; });
  }
  throw new SessionExpiredError();
}

export async function apiRequest(path: string, options: RequestInit = {}) {
  if (!accessToken) throw new Error("Sign in with Microsoft to continue.");
  const provider = accessToken;
  const send = async (forceRefresh: boolean) => {
    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${await provider({ forceRefresh })}`);
    return fetch(`/api${path}`, { ...options, headers, cache: "no-store" });
  };
  let response: Response;
  try {
    response = await send(false);
    if (response.status === 401 && reauthenticate) {
      // SSO guide: on 401 try one silent renewal, then sign in again.
      response = await send(true);
      if (response.status === 401) requireSignIn();
    }
  } catch (e) {
    // Token acquisition failing (e.g. interaction_required) also means the user must sign in again.
    // Cancelled requests and network errors keep their own behaviour.
    if (e instanceof SessionExpiredError || (e as Error).name === "AbortError" || !reauthenticate || !isTokenError(e)) throw e;
    return requireSignIn();
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 404 && body.detail === "Not Found" && (/^\/content\//.test(path) || path.includes("/eligibility"))) {
      throw new Error("The running API needs updating. Restart the calibration server to enable page editing and review categories.");
    }
    const detail = typeof body.detail === "string" ? body.detail : "";
    if (response.status === 403) throw new AccessDeniedError(detail || "You don't have access to this.");
    throw new Error(detail || "The request could not be completed.");
  }
  return response;
}

// MSAL errors carry an `errorCode`; fetch/network failures do not.
function isTokenError(e: unknown) {
  return typeof e === "object" && e !== null && "errorCode" in e;
}

function sessionPath(path: string, sessionId?: string | null, cycleId?: string | null) {
  const query = new URLSearchParams();
  if (sessionId) query.set("session_id", sessionId);
  if (cycleId) query.set("cycle_id", cycleId);
  return query.size ? `${path}?${query}` : path;
}

export async function fetchEmployees(sessionId?: string | null, cycleId?: string | null, signal?: AbortSignal): Promise<Employee[]> {
  const res = await apiRequest(sessionPath("/employees", sessionId, cycleId), { signal });
  if (!res.ok) throw new Error("Unable to load employees");
  return res.json();
}

export async function fetchEmployeeSummaries(sessionId?: string | null, cycleId?: string | null, signal?: AbortSignal): Promise<Employee[]> {
  const path = sessionPath("/employees", sessionId, cycleId);
  return (await apiRequest(`${path}${path.includes("?") ? "&" : "?"}summary=true`, { signal })).json();
}

/** Direct-report columns for Comparison and Dashboard; the server validates the view and perspective. */
export async function fetchComparisonGroups(sessionId?: string | null, rootId?: string | null, signal?: AbortSignal): Promise<ComparisonGroups> {
  const query = new URLSearchParams();
  if (sessionId) query.set("session_id", sessionId);
  if (rootId) query.set("root", rootId);
  return (await apiRequest(query.size ? `/comparison-groups?${query}` : "/comparison-groups", { signal })).json();
}

export async function fetchEmployee(employeeId: string, sessionId?: string | null, cycleId?: string | null, signal?: AbortSignal): Promise<Employee> {
  return (await apiRequest(sessionPath(`/employees/${encodeURIComponent(employeeId)}`, sessionId, cycleId), { signal })).json();
}

export async function patchCalibration(
  employeeId: string,
  body: { calibrated_rating?: number | null; rationale?: string; rationale_reason?: string; include_in_review?: boolean },
  sessionId?: string | null,
  cycleId?: string | null,
): Promise<Employee> {
  const res = await apiRequest(sessionPath(`/employees/${encodeURIComponent(employeeId)}/calibration`, sessionId, cycleId), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Unable to save calibration");
  const employee = await res.json();
  window.dispatchEvent(new CustomEvent("calibration-history-updated", {detail:employeeId}));
  return employee;
}

export async function revertCalibration(employeeId: string, sessionId?: string | null, cycleId?: string | null): Promise<Employee> {
  const res = await apiRequest(sessionPath(`/employees/${encodeURIComponent(employeeId)}/revert`, sessionId, cycleId), { method: "POST" });
  if (!res.ok) throw new Error("Unable to revert calibration");
  const employee = await res.json();
  window.dispatchEvent(new CustomEvent("calibration-history-updated", {detail:employeeId}));
  return employee;
}

export async function fetchHealth(sessionId?: string | null): Promise<{ status: string; database: string; employee_count: number }> {
  const res = await apiRequest(sessionPath("/health", sessionId));
  if (!res.ok) throw new Error("API is unavailable");
  return res.json();
}

export async function saveEligibility(id: string, excluded: boolean, reason: string, sessionId?: string | null, cycleId?: string | null): Promise<Employee> {
  return (await apiRequest(sessionPath(`/employees/${encodeURIComponent(id)}/eligibility`, sessionId, cycleId), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ excluded, reason }) })).json();
}
