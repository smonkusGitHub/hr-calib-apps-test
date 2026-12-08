import { afterEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, SessionExpiredError, apiRequest, fetchEmployee, fetchEmployeeSummaries, fetchEmployees, fetchHealth, patchCalibration, revertCalibration, setReauthHandler, setTokenProvider } from "./api";

// The re-auth loop guard lives in sessionStorage; without this it leaks between tests.
afterEach(() => { setTokenProvider(null); setReauthHandler(null); sessionStorage.clear(); vi.unstubAllGlobals(); });

describe("authenticated, scoped requests", () => {
  it("explains a missing feature route while preserving scoped employee errors", async () => {
    setTokenProvider(async () => "access-token");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 })));
    await expect(apiRequest("/content/about")).rejects.toThrow("Restart the calibration server");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Employee not found" }), { status: 404 })));
    await expect(apiRequest("/employees/unknown/eligibility")).rejects.toThrow("Employee not found");
  });
  it("preserves the selected review, session and cancellation on summaries and deferred details", async () => {
    setTokenProvider(async () => "access-token");
    const fetcher = vi.fn(async () => new Response("{}")); vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    await fetchEmployeeSummaries("session-id", "2025", controller.signal);
    await fetchEmployee("employee/id", "session-id", "2025", controller.signal);
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      "/api/employees?session_id=session-id&cycle_id=2025&summary=true",
      "/api/employees/employee%2Fid?session_id=session-id&cycle_id=2025",
    ]);
    for (const [, options] of fetcher.mock.calls as unknown as [string, RequestInit][]) expect(options.signal).toBe(controller.signal);
  });
  it("does not fetch employee data without a signed-in token provider", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    await expect(fetchEmployees()).rejects.toThrow("Sign in");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("includes the session on all employee reads, calibration writes and health counts", async () => {
    setTokenProvider(async () => "access-token");
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    await fetchEmployees("session-id");
    await patchCalibration("employee/id", { calibrated_rating: 4 }, "session-id");
    await revertCalibration("employee/id", "session-id");
    await fetchHealth("session-id");
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      "/api/employees?session_id=session-id",
      "/api/employees/employee%2Fid/calibration?session_id=session-id",
      "/api/employees/employee%2Fid/revert?session_id=session-id",
      "/api/health?session_id=session-id",
    ]);
    for (const [, options] of fetcher.mock.calls as unknown as [string, RequestInit][]) {
      expect(new Headers(options.headers).get("Authorization")).toBe("Bearer access-token");
      expect(options.cache).toBe("no-store");
    }
  });

  it("never retries a rejected session request with an unscoped request", async () => {
    setTokenProvider(async () => "access-token");
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ detail: "Session not found" }), { status: 404 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(fetchEmployees("hidden-session")).rejects.toThrow("Session not found");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("revoking the provider prevents subsequent requests", async () => {
    setTokenProvider(async () => "access-token");
    setTokenProvider(null);
    await expect(apiRequest("/employees")).rejects.toThrow("Sign in");
  });
});

describe("401 and 403 handling", () => {
  const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

  it("renews the token silently once on 401 and retries the request with the new token", async () => {
    const provider = vi.fn(async (options?: { forceRefresh?: boolean }) => (options?.forceRefresh ? "fresh-token" : "stale-token"));
    const reauth = vi.fn();
    setTokenProvider(provider); setReauthHandler(reauth);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(401, { detail: "Invalid token" }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const response = await apiRequest("/employees", { signal: controller.signal });
    expect(await response.json()).toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(provider.mock.calls.map(([options]) => options?.forceRefresh)).toEqual([false, true]);
    const [first, second] = fetcher.mock.calls as unknown as [string, RequestInit][];
    expect(new Headers(first[1].headers).get("Authorization")).toBe("Bearer stale-token");
    expect(new Headers(second[1].headers).get("Authorization")).toBe("Bearer fresh-token");
    expect(second[1].signal).toBe(controller.signal);
    expect(reauth).not.toHaveBeenCalled();
  });

  it("starts one redirect sign-in when the retry is also rejected", async () => {
    const reauth = vi.fn(async () => {});
    setTokenProvider(async () => "token"); setReauthHandler(reauth);
    const fetcher = vi.fn(async () => json(401)); vi.stubGlobal("fetch", fetcher);
    const results = await Promise.allSettled([apiRequest("/employees"), apiRequest("/health")]);
    for (const result of results) expect(result).toMatchObject({ status: "rejected", reason: expect.any(SessionExpiredError) });
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it("starts a redirect sign-in when silent renewal needs interaction", async () => {
    const reauth = vi.fn(async () => {});
    setTokenProvider(async (options) => {
      if (options?.forceRefresh) throw Object.assign(new Error("interaction required"), { errorCode: "interaction_required" });
      return "token";
    });
    setReauthHandler(reauth);
    vi.stubGlobal("fetch", vi.fn(async () => json(401)));
    await expect(apiRequest("/employees")).rejects.toBeInstanceOf(SessionExpiredError);
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it("does not retry or redirect for prototype tokens (no re-auth handler)", async () => {
    setTokenProvider(async () => "prototype.synthetic");
    const fetcher = vi.fn(async () => json(401, { detail: "Invalid token" })); vi.stubGlobal("fetch", fetcher);
    await expect(apiRequest("/employees")).rejects.toThrow("Invalid token");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("raises a typed access error on 403, carrying the server's reason, without re-authenticating", async () => {
    const reauth = vi.fn();
    setTokenProvider(async () => "token"); setReauthHandler(reauth);
    const fetcher = vi.fn(async () => json(403, { detail: "An administrator must grant you access" })); vi.stubGlobal("fetch", fetcher);
    const error = await apiRequest("/me").catch((e) => e);
    expect(error).toBeInstanceOf(AccessDeniedError);
    expect(error.message).toBe("An administrator must grant you access");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(reauth).not.toHaveBeenCalled();
  });

  it("gives a plain message when a 403 has no detail", async () => {
    setTokenProvider(async () => "token");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 403 })));
    await expect(apiRequest("/me")).rejects.toThrow("don't have access");
  });

  it("leaves cancelled requests alone", async () => {
    const reauth = vi.fn();
    setTokenProvider(async () => "token"); setReauthHandler(reauth);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("Aborted", "AbortError"); }));
    await expect(apiRequest("/employees")).rejects.toMatchObject({ name: "AbortError" });
    expect(reauth).not.toHaveBeenCalled();
  });
});
