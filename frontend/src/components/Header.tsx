import { type ReactNode } from "react";
import { useApp } from "../context";
import { ReportButton } from "./BriefingModal";
import type { View } from "../types";

const icons = {
  home: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.4 7.2 8 2.6l5.6 4.6V13a1.2 1.2 0 0 1-1.2 1.2H3.6A1.2 1.2 0 0 1 2.4 13V7.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
  about: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.3" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 7.2 V11.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="4.9" r=".95" fill="currentColor" />
    </svg>
  ),
  matrix: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.6" y="1.6" width="4.6" height="12.8" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <rect x="9.8" y="1.6" width="4.6" height="12.8" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  ),
  curve: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.8 11.6 L5.6 6.2 L9.4 9 L14.2 3.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M1.8 14.2 H14.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  ),
  dashboard: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.3" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  ),
};

type NavKey = "home" | "about" | "matrix" | "curve" | "dashboard";

export function Header({ account, configureOpen, onConfigure, onNavigate, panelOpen, workspaceOpen, onWorkspaceSettings }: {
  account?: ReactNode; configureOpen?: boolean; onConfigure?: () => void; onNavigate?: (next: View) => void; panelOpen?: boolean;
  workspaceOpen?: boolean; onWorkspaceSettings?: () => void;
}) {
  const {
    view, setView, aboutAcknowledged, setDefsOpen, setMatrixExpand, setFilterPanelOpen, setRatingMenu,
  } = useApp();
  const go = (next: View) => {
    onNavigate?.(next);
    setView(next);
    setMatrixExpand(null);
    if (next === "curve" || next === "home" || next === "about") {
      setFilterPanelOpen(false);
      setRatingMenu(false);
    }
  };

  const items: { key: NavKey; label: string; icon: ReactNode; gated?: boolean }[] = [
    { key: "home", label: "Home", icon: icons.home },
    { key: "about", label: "About", icon: icons.about },
    { key: "matrix", label: "Calibrate", icon: icons.matrix, gated: true },
    { key: "curve", label: "Curve", icon: icons.curve, gated: true },
    { key: "dashboard", label: "Dashboard", icon: icons.dashboard, gated: true },
  ];

  const isOn = (key: NavKey) => {
    if (panelOpen) return false;
    if (key === "matrix") return view === "matrix" || view === "compare";
    return view === key;
  };

  const landing = panelOpen || view === "home" || view === "about";

  return (
    <header className={`top-nav${landing ? " top-nav-landing" : ""}`}>
      <button type="button" className="top-brand" onClick={() => go("home")} title="Home">
        <span className="top-brand-mark">CPA</span>
        <span className="top-brand-text">
          <span className="top-brand-name">CPA Australia</span>
          <span className="top-brand-sub">Performance calibration</span>
        </span>
      </button>

      <nav className="top-links" aria-label="Primary">
        {items.map((item) => {
          const locked = Boolean(item.gated && !aboutAcknowledged);
          return (
            <button
              key={item.key}
              type="button"
              className={`top-link${isOn(item.key) ? " on" : ""}${locked ? " is-locked" : ""}`}
              onClick={() => go(item.key)}
              title={locked ? "Read the About guide first" : item.label}
              aria-disabled={locked || undefined}
            >
              {item.icon}
              {item.label}
            </button>
          );
        })}
        {onWorkspaceSettings ? <button type="button" className={`top-link${workspaceOpen ? " on" : ""}`} onClick={onWorkspaceSettings}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" stroke="currentColor" strokeWidth="1.6"/><circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6"/></svg>
          View settings
        </button> : null}
        {onConfigure ? <button type="button" className={`top-link${configureOpen ? " on" : ""}`} onClick={onConfigure}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="1.7"/><circle cx="9" cy="6" r="2" fill="white" stroke="currentColor"/><circle cx="16" cy="12" r="2" fill="white" stroke="currentColor"/><circle cx="8" cy="18" r="2" fill="white" stroke="currentColor"/></svg>
          Configure
        </button> : null}
      </nav>

      <div className="top-actions">
        {!landing ? (
          <>
            <ReportButton />
            <button className="primary" onClick={() => setDefsOpen(true)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="6.4" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8 7.2 V11.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="8" cy="4.9" r=".95" fill="currentColor" />
              </svg>
              Definitions
            </button>
          </>
        ) : null}
        {account}
      </div>
    </header>
  );
}
