import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InteractionRequiredAuthError } from "@azure/msal-browser";
import { AuthGate, resetAuthInitialization } from "./AuthGate";
import { setReauthHandler, setTokenProvider } from "./api";

// A hand-rolled MSAL client: the real one needs a browser identity provider.
const msal = vi.hoisted(() => ({
  client: {
    initialize: vi.fn(),
    handleRedirectPromise: vi.fn(),
    getActiveAccount: vi.fn(),
    getAllAccounts: vi.fn(),
    setActiveAccount: vi.fn(),
    acquireTokenSilent: vi.fn(),
    loginRedirect: vi.fn(),
    logoutRedirect: vi.fn(),
  },
  constructed: vi.fn(),
}));
vi.mock("@azure/msal-browser", () => {
  class InteractionRequiredAuthError extends Error { errorCode = "interaction_required"; }
  class PublicClientApplication {
    constructor(config: unknown) { msal.constructed(config); return msal.client as unknown as PublicClientApplication; }
  }
  return {
    PublicClientApplication,
    InteractionRequiredAuthError,
    CacheLookupPolicy: { Default: 0, AccessToken: 1, AccessTokenAndRefreshToken: 2, RefreshToken: 3, RefreshTokenAndNetwork: 4, Skip: 5 },
    BrowserCacheLocation: { SessionStorage: "sessionStorage", MemoryStorage: "memoryStorage", LocalStorage: "localStorage" },
  };
});
vi.mock("./SessionWorkspace", () => ({
  SessionWorkspace: ({ name, onSignOut }: { name: string; onSignOut: () => void }) =>
    <div>Workspace for {name}<button onClick={onSignOut}>Sign out</button></div>,
}));
vi.mock("./PrototypeGate", () => ({ PrototypeGate: () => <div>Prototype gate</div> }));

const account = { homeAccountId: "home", username: "ada@cpa.example", name: "Ada Lovelace" };
const entraConfig = { tenant_id: "tenant-id", client_id: "spa-client-id", scope: "api://api-id/access_as_user" };

let container: HTMLDivElement;
let root: Root;
let meResponse: { status: number; body: unknown };
let apiCalls: { path: string; authorization: string | null }[];

// Plain objects, not Response: some tests run with fake timers, which Response streams dislike.
function fakeResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function stubServer(config: Record<string, unknown> = entraConfig) {
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/auth/config") return fakeResponse(200, config);
    apiCalls.push({ path, authorization: new Headers(init?.headers).get("Authorization") });
    if (path === "/api/me") return fakeResponse(meResponse.status, meResponse.body);
    throw new Error(`Unexpected request: ${path}`);
  }));
}

async function flush() {
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
}

async function mount() {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<AuthGate />));
  await flush();
}

function button(label: string) {
  return [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
}

async function advance(ms: number) {
  await act(async () => { vi.advanceTimersByTime(ms); });
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  resetAuthInitialization();
  apiCalls = [];
  sessionStorage.clear();
  meResponse = { status: 200, body: { id: "u1", role: "manager", employee_id: "E1" } };
  window.history.replaceState(null, "", "/");
  msal.client.initialize.mockResolvedValue(undefined);
  msal.client.handleRedirectPromise.mockResolvedValue(null);
  msal.client.getActiveAccount.mockReturnValue(null);
  msal.client.getAllAccounts.mockReturnValue([]);
  msal.client.acquireTokenSilent.mockResolvedValue({ accessToken: "api-access-token", idToken: "id-token" });
  msal.client.loginRedirect.mockResolvedValue(undefined);
  msal.client.logoutRedirect.mockResolvedValue(undefined);
  stubServer();
});

afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  setTokenProvider(null); setReauthHandler(null);
  vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("redirect sign-in", () => {
  it("configures PKCE redirect URIs and sessionStorage, and shows the sign-in screen without a session", async () => {
    await mount();
    const config = msal.constructed.mock.calls[0][0] as { auth: Record<string, unknown>; cache: Record<string, unknown> };
    expect(config.auth.clientId).toBe("spa-client-id");
    expect(config.auth.redirectUri).toBe(`${window.location.origin}/login/callback`);
    expect(config.auth.postLogoutRedirectUri).toBe(`${window.location.origin}/logout`);
    expect(config.cache.cacheLocation).toBe("sessionStorage");
    expect(button("Sign in with Microsoft")).toBeTruthy();
    expect(apiCalls).toEqual([]);
  });

  it("starts loginRedirect (not a popup) with the API scope when the button is clicked", async () => {
    await mount();
    await act(async () => button("Sign in with Microsoft")!.click());
    expect(msal.client.loginRedirect).toHaveBeenCalledWith({
      scopes: ["openid", "profile", "email", "api://api-id/access_as_user"], prompt: "select_account",
    });
  });

  it("finishes the redirect on /login/callback, loads /api/me with the access token, and cleans the URL", async () => {
    window.history.replaceState(null, "", "/login/callback#code=abc&state=xyz");
    msal.client.handleRedirectPromise.mockResolvedValue({ account });
    await mount();
    expect(msal.client.handleRedirectPromise).toHaveBeenCalledTimes(1);
    expect(msal.client.setActiveAccount).toHaveBeenCalledWith(account);
    expect(container.textContent).toContain("Workspace for Ada Lovelace");
    expect(apiCalls).toEqual([{ path: "/api/me", authorization: "Bearer api-access-token" }]);
    expect(window.location.pathname).toBe("/");
    expect(window.location.hash).toBe("");
  });

  it("shows the problem on the sign-in screen when MSAL rejects the callback (for example a state mismatch)", async () => {
    window.history.replaceState(null, "", "/login/callback#code=abc&state=wrong");
    msal.client.handleRedirectPromise.mockRejectedValue(new Error("state_mismatch"));
    await mount();
    expect(container.querySelector("[role=alert]")?.textContent).toContain("state_mismatch");
    expect(button("Sign in with Microsoft")).toBeTruthy();
    expect(window.location.pathname).toBe("/");
  });

  it("lands on /logout with the sign-in screen and a signed-out note, ignoring any cached account", async () => {
    window.history.replaceState(null, "", "/logout");
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    expect(container.textContent).toContain("You've signed out");
    expect(button("Sign in with Microsoft")).toBeTruthy();
    expect(apiCalls).toEqual([]);
    expect(window.location.pathname).toBe("/");
  });

  it("signs out with logoutRedirect and drops the workspace", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    await act(async () => button("Sign out")!.click());
    expect(msal.client.logoutRedirect).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Workspace for");
  });
});

describe("persistent 401", () => {
  it("stops after one redirect and shows an error instead of looping", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    meResponse = { status: 401, body: { detail: "Invalid token" } };
    await mount();
    // The first 401 (after a forced refresh) starts one redirect sign-in and records the time.
    expect(msal.client.loginRedirect).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("calib.reauthAt")).toBeTruthy();
    // Entra bounces straight back: a fresh page load, 401 again within two minutes.
    await act(async () => root.unmount()); container.remove();
    resetAuthInitialization(); setTokenProvider(null); setReauthHandler(null);
    await mount();
    expect(msal.client.loginRedirect).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[role=alert]")?.textContent).toContain("server rejected your token");
    expect(button("Sign in with Microsoft")).toBeTruthy();
  });

  it("clears the loop guard once /api/me succeeds", async () => {
    sessionStorage.setItem("calib.reauthAt", String(Date.now()));
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    expect(container.textContent).toContain("Workspace for Ada Lovelace");
    expect(sessionStorage.getItem("calib.reauthAt")).toBeNull();
  });
});

describe("restoring a session after refresh", () => {
  it("never uses the iframe fallback: silent calls use the cache and refresh token only", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    for (const [request] of msal.client.acquireTokenSilent.mock.calls) expect(request.cacheLookupPolicy).toBe(2);
  });

  it("restores the cached account silently, without a button click", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    expect(msal.client.loginRedirect).not.toHaveBeenCalled();
    expect(msal.client.setActiveAccount).toHaveBeenCalledWith(account);
    expect(container.textContent).toContain("Workspace for Ada Lovelace");
  });

  it("shows the sign-in screen for any MSAL error during restore", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    msal.client.acquireTokenSilent.mockRejectedValue(Object.assign(new Error("timed out"), { errorCode: "monitor_window_timeout" }));
    await mount();
    expect(button("Sign in with Microsoft")).toBeTruthy();
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("falls back to the sign-in screen, without an error, when silent renewal needs interaction", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    msal.client.acquireTokenSilent.mockRejectedValue(new InteractionRequiredAuthError());
    await mount();
    expect(button("Sign in with Microsoft")).toBeTruthy();
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(apiCalls).toEqual([]);
  });
});

describe("access denied", () => {
  it("explains a 403 from /api/me as missing access rather than a generic error", async () => {
    msal.client.getAllAccounts.mockReturnValue([account]);
    meResponse = { status: 403, body: { detail: "An administrator must grant you access" } };
    await mount();
    const message = container.querySelector("[role=alert]")?.textContent ?? "";
    expect(message).toContain("You don't have access to Performance calibration.");
    expect(message).toContain("An administrator must grant you access");
    expect(container.textContent).not.toContain("Workspace for");
  });
});

describe("idle timeout", () => {
  async function mountSignedInWithFakeTimers(config: Record<string, unknown> = entraConfig) {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    stubServer(config);
    msal.client.getAllAccounts.mockReturnValue([account]);
    await mount();
    expect(container.textContent).toContain("Workspace for Ada Lovelace");
  }

  it("warns a minute before and then signs out (default 30 minutes)", async () => {
    await mountSignedInWithFakeTimers();
    await advance(29 * 60_000 - 5_000);
    expect(container.querySelector("[role=alertdialog]")).toBeNull();
    await advance(10_000);
    expect(container.querySelector("[role=alertdialog]")?.textContent).toContain("Stay signed in");
    expect(msal.client.logoutRedirect).not.toHaveBeenCalled();
    await advance(60_000);
    expect(msal.client.logoutRedirect).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Workspace for");
    expect(sessionStorage.getItem("calib.idleSignOut")).toBe("30");
  });

  it("explains an idle sign-out on the /logout landing, once", async () => {
    sessionStorage.setItem("calib.idleSignOut", "30");
    window.history.replaceState(null, "", "/logout");
    await mount();
    expect(container.textContent).toContain("You were signed out after 30 minutes of inactivity.");
    expect(sessionStorage.getItem("calib.idleSignOut")).toBeNull();
  });

  it("keeps the session when the user chooses Stay signed in", async () => {
    await mountSignedInWithFakeTimers();
    await advance(29 * 60_000 + 10_000);
    await act(async () => button("Stay signed in")!.click());
    expect(container.querySelector("[role=alertdialog]")).toBeNull();
    await advance(20 * 60_000);
    expect(msal.client.logoutRedirect).not.toHaveBeenCalled();
  });

  it("honours idle_timeout_minutes from /api/auth/config", async () => {
    await mountSignedInWithFakeTimers({ ...entraConfig, idle_timeout_minutes: 2 });
    await advance(61_000);
    expect(container.querySelector("[role=alertdialog]")).toBeTruthy();
    await advance(60_000);
    expect(msal.client.logoutRedirect).toHaveBeenCalledTimes(1);
  });

  it("is not active in prototype mode, and prototype mode never builds an MSAL client", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    stubServer({ mode: "synthetic_prototype" });
    await mount();
    expect(container.textContent).toContain("Prototype gate");
    expect(msal.constructed).not.toHaveBeenCalled();
    await advance(31 * 60_000);
    expect(container.querySelector("[role=alertdialog]")).toBeNull();
    expect(msal.client.logoutRedirect).not.toHaveBeenCalled();
  });
});
