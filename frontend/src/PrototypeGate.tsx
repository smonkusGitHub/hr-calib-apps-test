import { useEffect, useState } from "react";
import { apiRequest, setTokenProvider } from "./api";
import { SessionWorkspace } from "./SessionWorkspace";
import type { TestAccount } from "./components/AccountMenu";

export function PrototypeGate() {
  const [profiles, setProfiles] = useState<TestAccount[]>([]);
  const [active, setActive] = useState<TestAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (active) return;
    let alive = true;
    fetch("/api/prototype/profiles", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Accounts are unavailable. Please try again.");
      const rows = await response.json(); if (alive) setProfiles(rows);
    }).catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [active]);

  async function enter(account: TestAccount) {
    setActive(null); setTokenProvider(null); setBusy(true); setError(null);
    try {
      const response = await fetch("/api/prototype/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile_id: account.id }) });
      if (!response.ok) throw new Error("Could not open this account.");
      const result = await response.json(); setTokenProvider(async () => result.access_token);
      const me = await (await apiRequest("/me")).json();
      setActive({ ...account, ...me });
    } catch (e) { setError((e as Error).message); setTokenProvider(null); }
    finally { setBusy(false); }
  }

  return active ? <SessionWorkspace key={active.id} user={active} name={active.name} prototype onSwitch={(a) => void enter(a)}
    onSignOut={() => { setActive(null); setTokenProvider(null); }} /> : <main className="account-entry">
      <div className="entry-brand"><span className="top-brand-mark">CPA</span><span>CPA Australia<small>Performance calibration</small></span></div>
      <span className="section-kicker">Your calibration workspace</span>
      <h1>One organisation.<br />The right view for everyone.</h1>
      <p className="entry-intro">Choose an account to review its authorised teams. Everyone works from the same Workforce and PDP extracts.</p>
      <div className="prototype-personas">{profiles.map((profile) => <button disabled={busy} className="card prototype-persona" key={profile.id} onClick={() => void enter(profile)}>
        <span className="prototype-role">{profile.role.replaceAll("_", " ")}</span><h2>{profile.name}</h2>
        {profile.employee_count !== undefined ? <div className="persona-stat"><strong>{profile.employee_count}</strong><span>people{profile.reporting_levels ? ` · ${profile.reporting_levels} reporting levels` : ""}</span></div> : null}
        <p>{profile.department || profile.description}</p><span className="prototype-enter">Open workspace →</span>
      </button>)}</div>
      {busy ? <p role="status">Opening your workspace…</p> : null}{error ? <p role="alert">{error}</p> : null}
      <p className="entry-footnote">Test accounts · Fictional employee data. These accounts do not verify identity through Microsoft or Okta.</p>
    </main>;
}
