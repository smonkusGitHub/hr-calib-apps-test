import { useEffect, useState } from "react";
import { BrowserCacheLocation, CacheLookupPolicy, PublicClientApplication, type AccountInfo } from "@azure/msal-browser";
import { AccessDeniedError, REAUTH_STORAGE_NAME, SessionExpiredError, apiRequest, setReauthHandler, setTokenProvider } from "./api";
import { SessionWorkspace } from "./SessionWorkspace";
import { PrototypeGate } from "./PrototypeGate";
import { IdleGuard } from "./IdleGuard";
import { DEFAULT_IDLE_MINUTES } from "./useIdleTimeout";
import type { Scope } from "./scope";

type AuthConfig = { tenant_id: string; client_id: string; scope: string; idle_timeout_minutes?: number };
export type CurrentUser = { id: string; role: "manager" | "hr_partner" | "administrator"; employee_id: string | null; scope?: Scope; calibration_locked?: boolean };

// Where the browser landed. Entra sends the user back to /login/callback, and
// logoutRedirect ends on /logout (SSO guide: redirect and post-logout URIs).
type Landing = "callback" | "logout" | "app";
type Setup =
  | { mode: "entra"; client: PublicClientApplication; config: AuthConfig; landing: Landing; account: AccountInfo | null; redirectError: string | null }
  | { mode: "synthetic_prototype" };

// Authorization Code flow with PKCE is the msal-browser default; there is no implicit flow here.
const LOGIN_SCOPES = (config: AuthConfig) => ["openid", "profile", "email", config.scope];

// Set just before an idle sign-out so /logout can say why.
const IDLE_SIGNOUT_KEY = "calib.idleSignOut";

let initialization: Promise<Setup> | null = null;

/** Test hook: lets each test start from a fresh MSAL setup. */
export function resetAuthInitialization() {
  initialization = null;
}

function currentLanding(): Landing {
  if (window.location.pathname === "/login/callback") return "callback";
  if (window.location.pathname === "/logout") return "logout";
  return "app";
}

function initialize() {
  initialization ??= (async () => {
    const response = await fetch("/api/auth/config", { cache: "no-store" });
    if (!response.ok) throw new Error("Microsoft sign-in is awaiting organisation configuration. Contact your administrator.");
    const config = await response.json();
    if (config.mode === "synthetic_prototype") return { mode: "synthetic_prototype" as const };
    const origin = window.location.origin;
    const client = new PublicClientApplication({
      auth: {
        clientId: config.client_id,
        authority: `https://login.microsoftonline.com/${config.tenant_id}`,
        redirectUri: `${origin}/login/callback`,
        postLogoutRedirectUri: `${origin}/logout`,
        // We process the response on /login/callback ourselves, then tidy the URL.
        navigateToLoginRequestUrl: false,
      },
      // sessionStorage survives a refresh but is per-tab and cleared on close (allowed by the SSO guide;
      // localStorage is not). storeAuthStateInCookie stays off (the msal-browser default).
      cache: { cacheLocation: BrowserCacheLocation.SessionStorage },
    });
    await client.initialize();
    const landing = currentLanding();
    // Completes the code exchange and validates `state`; resolves to null on a normal page load.
    let account: AccountInfo | null = null;
    let redirectError: string | null = null;
    try {
      account = (await client.handleRedirectPromise())?.account ?? null;
    } catch (e) {
      redirectError = (e as Error).message || "Microsoft sign-in could not be completed.";
    }
    // After a refresh there is no redirect result, but msal may still hold the signed-in account.
    if (!account && landing !== "logout") account = client.getActiveAccount() ?? client.getAllAccounts()[0] ?? null;
    if (landing !== "app") window.history.replaceState(null, "", "/");
    return { mode: "entra" as const, client, config: config as AuthConfig, landing, account, redirectError };
  })();
  return initialization;
}

function signedOutNotice() {
  let minutes: string | null = null;
  try {
    minutes = sessionStorage.getItem(IDLE_SIGNOUT_KEY);
    sessionStorage.removeItem(IDLE_SIGNOUT_KEY);
  } catch { /* storage unavailable */ }
  return minutes ? `You were signed out after ${minutes} minutes of inactivity.` : "You've signed out.";
}

// 403 on sign-in: the account is valid in Entra but has not been granted access in the app.
function accessMessage(e: Error) {
  const reason = e.message.replace(/\.?$/, ".");
  return `You don't have access to Performance calibration. ${reason}`;
}

export function AuthGate() {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [name, setName] = useState("");
  const [prototype, setPrototype] = useState(false);
  const [idleMinutes, setIdleMinutes] = useState(DEFAULT_IDLE_MINUTES);

  async function openWorkspace(client: PublicClientApplication, config: AuthConfig, account: AccountInfo) {
    client.setActiveAccount(account);
    setIdleMinutes(config.idle_timeout_minutes || DEFAULT_IDLE_MINUTES);
    // Never fall back to a hidden iframe (the CSP forbids framing): with no usable refresh token MSAL
    // throws InteractionRequiredAuthError at once and we do a full redirect instead.
    setTokenProvider(async ({ forceRefresh } = {}) => {
      const token = await client.acquireTokenSilent({
        account, scopes: [config.scope],
        cacheLookupPolicy: forceRefresh ? CacheLookupPolicy.RefreshToken : CacheLookupPolicy.AccessTokenAndRefreshToken,
      });
      return token.accessToken;
    });
    // api.ts calls this when a 401 survives a silent refresh.
    setReauthHandler(() => client.loginRedirect({ scopes: LOGIN_SCOPES(config), account }));
    // Throws InteractionRequiredAuthError when the cached session can no longer be renewed silently.
    await client.acquireTokenSilent({ account, scopes: [config.scope], cacheLookupPolicy: CacheLookupPolicy.AccessTokenAndRefreshToken });
    const response = await apiRequest("/me");
    try { sessionStorage.removeItem(REAUTH_STORAGE_NAME); } catch { /* storage unavailable */ }
    setUser(await response.json());
    setName(account.name || account.username);
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      const setup = await initialize();
      if (!alive) return;
      if (setup.mode === "synthetic_prototype") { setPrototype(true); return; }
      if (setup.landing === "logout") setNotice(signedOutNotice());
      if (setup.redirectError) setError(setup.redirectError);
      else if (setup.account) {
        try {
          await openWorkspace(setup.client, setup.config, setup.account);
        } catch (e) {
          // Any MSAL error during restore (interaction required, expired or revoked session) means
          // "show the sign-in screen", not an error banner.
          if ((e as { errorCode?: string })?.errorCode) { setTokenProvider(null); setReauthHandler(null); return; }
          // api.ts has already started a redirect sign-in; nothing to show.
          if (e instanceof SessionExpiredError) return;
          throw e;
        }
      }
    })().catch((e: Error) => {
      if (!alive) return;
      setTokenProvider(null); setReauthHandler(null); setUser(null);
      setError(e instanceof AccessDeniedError ? accessMessage(e) : e.message);
    }).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  async function signIn() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const setup = await initialize();
      if (setup.mode !== "entra") return;
      // Leaves the page for Microsoft; the result is handled by initialize() on /login/callback.
      await setup.client.loginRedirect({ scopes: LOGIN_SCOPES(setup.config), prompt: "select_account" });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function signOut(idle = false) {
    if (idle) {
      try { sessionStorage.setItem(IDLE_SIGNOUT_KEY, String(idleMinutes)); } catch { /* storage unavailable */ }
    }
    setUser(null); setTokenProvider(null); setReauthHandler(null);
    const setup = await initialize();
    if (setup.mode !== "entra") return;
    await setup.client.logoutRedirect({ account: setup.client.getActiveAccount() });
  }

  if (prototype) return <PrototypeGate />;
  if (user) {
    // Idle sign-out applies to Microsoft sign-in only; prototype mode returned above.
    return (
      <>
        <SessionWorkspace user={user} name={name} onSignOut={() => void signOut()} />
        <IdleGuard minutes={idleMinutes} onTimeout={() => void signOut(true)} />
      </>
    );
  }
  return (
    <div className="shell" style={{ alignItems: "center", justifyContent: "center" }}>
      <div className="panel" style={{ maxWidth: 460, padding: 32 }}>
        <h1>Performance calibration</h1>
        <p>Sign in with your work Microsoft account. Access is available to invited managers and authorised People &amp; Culture partners.</p>
        {notice ? <p role="status" style={{ fontSize: 13 }}>{notice}</p> : null}
        <button className="primary" type="button" disabled={!ready || busy} onClick={() => void signIn()}>
          {busy ? "Signing in…" : "Sign in with Microsoft"}
        </button>
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
