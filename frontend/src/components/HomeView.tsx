import { useState, type ReactNode } from "react";
import { useApp } from "../context";
import type { View } from "../types";

type Tile = {
  key: string;
  status: "now" | "planned";
  title: string;
  body: string;
  hint: string;
  target?: View;
  demo: ReactNode;
};

const TILES: Tile[] = [
  {
    key: "about",
    status: "now",
    title: "About",
    body: "Start here. PDP rhythm and structure, why we calibrate after leader ratings, and how Calibrate, Curve, and Dashboard support a fair leadership conversation — before you open the working modules.",
    hint: "Recommended first",
    target: "about",
    demo: <DemoAbout />,
  },
  {
    key: "matrix",
    status: "now",
    title: "Calibrate",
    body: "The moderation surface: kanban of people across the five-point scale plus Missing data. Hover for a preview, open the details drawer for goals and rationale, drag to moderate, filter by manager or group, then switch to Comparison for multi-manager meetings.",
    hint: "Kanban · Comparison · drawer",
    target: "matrix",
    demo: <DemoMatrix />,
  },
  {
    key: "curve",
    status: "now",
    title: "Curve",
    body: "Calibrate the shape of ratings as a live bell curve. Filter the population, break out by department, manager, gender, tenure or other fields, overlay a target, compare original vs calibrated, and turn on last year as a dotted overlay — the curve moves as you moderate in Calibrate.",
    hint: "Filters · last year · live shape",
    target: "curve",
    demo: <DemoCurve />,
  },
  {
    key: "dashboard",
    status: "now",
    title: "Dashboard",
    body: "Demographic and performance insight for the session: movement categories (including natural regression and underperforming), high and low performers, tenure vs rating, share vs count, drill-through lists, and Download report for takeaway briefings.",
    hint: "Movement · performers · report",
    target: "dashboard",
    demo: <DemoDashboard />,
  },
  {
    key: "share",
    status: "planned",
    title: "Share and configuration",
    body: "Share a calibration meeting view with your leadership team and configure who can see and moderate which people — access scoped so teams below you stay appropriately redacted.",
    hint: "Meeting share · access",
    demo: <DemoShare />,
  },
];

export function HomeView() {
  const { setView, aboutAcknowledged } = useApp();
  const [comingSoon, setComingSoon] = useState(false);

  const open = (target?: View) => {
    if (!target) {
      setComingSoon(true);
      return;
    }
    setComingSoon(false);
    setView(target);
  };

  return (
    <div className="landing landing-tiles-only">
      {!aboutAcknowledged ? (
        <p className="landing-gate-hint" role="status">
          Start with <strong>About</strong> — acknowledge the leader guide once to unlock Calibrate, Curve, and Dashboard.
        </p>
      ) : null}
      <section className="landing-tiles" aria-label="Calibration modules">
        {TILES.map((tile) => {
          const locked = Boolean(tile.target && tile.target !== "about" && !aboutAcknowledged);
          return (
            <button
              key={tile.key}
              type="button"
              className={`landing-tile landing-tile-${tile.key}${tile.status === "planned" ? " is-planned" : ""}${tile.key === "about" ? " is-first" : ""}${locked ? " is-locked" : ""}`}
              onClick={() => open(tile.target)}
              title={locked ? "Read the About guide first" : undefined}
            >
              <div className="landing-tile-top">
                <span className={`landing-status landing-status-${tile.status}`}>
                  {tile.status === "now" ? "Available now" : "Planned"}
                </span>
                {tile.key === "about" ? <span className="landing-start-here">Start here</span> : null}
                {locked ? <span className="landing-locked-badge">Read About first</span> : null}
              </div>
              <strong className="landing-tile-title">{tile.title}</strong>
              <span className="landing-tile-hint">{tile.hint}</span>
              <span className="landing-tile-body">{tile.body}</span>
              <div className="landing-demo" aria-hidden="true">{tile.demo}</div>
            </button>
          );
        })}
      </section>

      {comingSoon ? (
        <div className="coming-soon" role="dialog" aria-labelledby="coming-soon-title">
          <div className="coming-soon-panel">
            <span className="landing-status landing-status-planned">Planned</span>
            <h2 id="coming-soon-title">Share and configuration</h2>
            <p>
              Share a meeting-ready calibration view with your leadership team, and configure who can see and moderate which people — with rows outside your mandate redacted.
            </p>
            <button type="button" className="landing-cta landing-cta-primary" onClick={() => setComingSoon(false)}>
              Back to home
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DemoAbout() {
  return (
    <div className="demo-stage demo-about">
      <div className="demo-pdp-bar"><span /><span /><span /><span /></div>
      <div className="demo-pdp-label">PDP → calibrate</div>
    </div>
  );
}

function DemoMatrix() {
  return (
    <div className="demo-stage demo-matrix">
      <div className="demo-matrix-board">
        <div className="demo-col">
          <em>3</em>
          <i className="demo-pill demo-pill-a" />
          <i className="demo-pill" />
        </div>
        <div className="demo-col">
          <em>4</em>
          <i className="demo-pill demo-pill-ghost" />
        </div>
        <div className="demo-col demo-col-missing">
          <em>?</em>
          <i className="demo-pill demo-pill-missing" />
        </div>
      </div>
      <aside className="demo-drawer">
        <b />
        <b />
        <b />
      </aside>
      <div className="demo-group-chip">Manager group</div>
    </div>
  );
}

function DemoCurve() {
  return (
    <div className="demo-stage demo-curve demo-curve-line">
      <svg className="demo-bell-svg" viewBox="0 0 200 70" aria-hidden="true">
        <path
          className="demo-bell-ly"
          d="M8 58 C 28 56, 40 48, 55 36 C 75 18, 90 10, 100 9 C 110 10, 125 18, 145 36 C 160 48, 172 56, 192 58"
          fill="none"
        />
        <path
          className="demo-bell-ty"
          d="M8 60 C 30 58, 42 46, 58 28 C 78 10, 90 6, 100 5 C 110 6, 122 10, 142 28 C 158 46, 170 58, 192 60"
          fill="none"
        />
      </svg>
      <div className="demo-filter-row">
        <span className="demo-fchip on">TY</span>
        <span className="demo-fchip demo-fchip-pulse">Last year</span>
      </div>
    </div>
  );
}

function DemoDashboard() {
  return (
    <div className="demo-stage demo-dash">
      <div className="demo-move">
        <i className="up" />
        <i className="flat" />
        <i className="nat" />
        <i className="down" />
      </div>
      <div className="demo-people-scroll">
        <span /><span /><span />
      </div>
    </div>
  );
}

function DemoShare() {
  return (
    <div className="demo-stage demo-share">
      <div className="demo-lock" />
      <div className="demo-share-line" />
    </div>
  );
}
