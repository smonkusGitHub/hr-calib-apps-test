import { useEffect, useRef, useState } from "react";
import type { CurrentUser } from "../AuthGate";

export type TestAccount = CurrentUser & { name: string; description: string; employee_count?: number; reporting_levels?: number; department?: string };

export function AccountMenu({ user, name, onSignOut, onSwitch }: {
  user: CurrentUser; name: string; onSignOut: () => void; onSwitch?: (account: TestAccount) => void;
}) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<TestAccount[]>([]);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: PointerEvent) { if (!container.current?.contains(event.target as Node)) setOpen(false); }
    function key(event: KeyboardEvent) { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } }
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    let alive = true;
    if (onSwitch) void fetch("/api/prototype/profiles", { cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw new Error("Accounts could not be loaded.");
      const rows = await r.json(); if (alive) setAccounts(rows);
    }).catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [open, onSwitch]);
  return <div className="account-menu" ref={container}>
    <button ref={trigger} className="account-trigger" aria-label="Account menu" aria-expanded={open} aria-controls="account-flyout" onClick={() => setOpen(!open)}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="3.4" stroke="currentColor" strokeWidth="1.7"/><path d="M5 21v-2a7 7 0 0 1 14 0v2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
    </button>
    {open ? <section id="account-flyout" className="account-flyout" aria-label="Account options">
      <div className="account-heading"><strong>{name}</strong><span>{user.role.replaceAll("_", " ")}</span></div>
      {onSwitch ? <><p className="account-caption">Change test account</p>
        <div className="account-options">{accounts.map((a) => <button key={a.id} className={`account-option${a.id === user.id ? " selected" : ""}`} disabled={a.id === user.id} onClick={() => { setOpen(false); onSwitch(a); }}>
          <span><strong>{a.name}</strong>{a.department ? <small>{a.department}</small> : null}<small>{a.role.replaceAll("_", " ")}{a.employee_count !== undefined ? ` · ${a.employee_count} people` : ""}{a.reporting_levels ? ` · ${a.reporting_levels} levels` : ""}</small></span><span aria-hidden="true">{a.id === user.id ? "✓" : "→"}</span>
        </button>)}</div>
        <p className="account-note">Test accounts use fictional employee data. Employer sign-in is not connected.</p>
      </> : null}
      {error ? <p role="alert">{error}</p> : null}
      <button className="account-signout" onClick={onSignOut}>Sign out</button>
    </section> : null}
  </div>;
}
