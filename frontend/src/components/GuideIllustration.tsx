export const illustrationLabels = {
  collaboration: "Shared calibration and reporting",
  kanban: "Rating columns and missing data",
  drawer: "Employee evidence drawer",
  filters: "Applying session filters",
  groups: "Comparing manager groups",
  curve: "Rating distribution curves",
  dashboard: "Movement dashboard",
} as const;
export type IllustrationVariant = keyof typeof illustrationLabels;
export function GuideIllustration({ variant }: { variant: IllustrationVariant }) {
  return <figure className="guide-illustration" data-guide-illustration={variant} role="img" aria-label={illustrationLabels[variant]}>
    {variant === "collaboration" ? (<div className="about-motion about-motion-collab" aria-hidden="true">
        <div className="about-collab-leaders">
          <span>You</span>
          <span>Peer</span>
          <span>Peer</span>
        </div>
        <div className="about-collab-core">Shared Calibrate</div>
        <div className="about-collab-pack">
          <strong>Download report</strong>
          <em>PDF briefing · takeaway</em>
        </div>
        <div className="about-collab-shield">Scoped · redacted below</div>
      </div>) : null}
    {variant === "kanban" ? (<div className="about-motion about-motion-missing" aria-hidden="true">
        <div className="about-motion-col">
          <span>3 Performing</span>
          <div className="about-motion-card">A. Lee</div>
        </div>
        <div className="about-motion-col">
          <span>4 Advancing</span>
          <div className="about-motion-card about-motion-card-a">A. Lee</div>
        </div>
        <div className="about-motion-col about-motion-col-missing">
          <span>Missing data</span>
          <div className="about-motion-card about-motion-card-missing">TBC</div>
        </div>
      </div>) : null}
    {variant === "drawer" ? (<div className="about-motion about-motion-drawer" aria-hidden="true">
        <div className="about-kanban-mini">
          <div className="about-mini-card is-selected">Selected</div>
          <div className="about-mini-card">Other</div>
        </div>
        <div className="about-drawer-demo about-drawer-demo-slide">
          <header>Person details</header>
          <p>Goals · Values · Team</p>
          <p className="muted">Write rationale after moderating…</p>
        </div>
      </div>) : null}
    {variant === "filters" ? (<div className="about-motion about-motion-filters" aria-hidden="true">
        <span className="about-chip-demo">Department · Finance ✕</span>
        <span className="about-chip-demo about-chip-demo-b">Manager · Sam Chen ✕</span>
        <span className="about-chip-demo about-chip-demo-c">Apply</span>
      </div>) : null}
    {variant === "groups" ? (<div className="about-motion about-motion-groups" aria-hidden="true">
        <div className="about-group">
          <header>Sam Chen</header>
          <div className="about-mini-card">A. Lee</div>
          <div className="about-mini-card">J. Ng</div>
        </div>
        <div className="about-group about-group-b">
          <header>Priya Shah</header>
          <div className="about-mini-card">R. Park</div>
        </div>
      </div>) : null}
    {variant === "curve" ? (<div className="about-motion about-motion-curve" aria-hidden="true">
        <BellCurveDemo />
        <div className="about-curve-filters">
          <span className="about-chip-demo">Calibrated TY</span>
          <span className="about-chip-demo about-chip-demo-b">Last year</span>
          <span className="about-chip-demo about-chip-demo-c">Finance</span>
        </div>
        <p className="about-curve-caption">Solid = this year calibrated · Dotted = last year</p>
      </div>) : null}
    {variant === "dashboard" ? (<div className="about-motion about-motion-dash" aria-hidden="true">
        <div className="about-dash-bars">
          <i className="up" />
          <i className="flat" />
          <i className="nat" />
          <i className="down" />
        </div>
        <div className="about-dash-list">
          <span>Sustained high · A. Lee</span>
          <span>Natural regression · J. Ng</span>
          <span>Underperforming · R. Park</span>
        </div>
      </div>) : null}
  </figure>;
}

function BellCurveDemo() {
  return (
    <svg className="about-bell-svg" viewBox="0 0 320 120" role="img" aria-hidden="true">
      <path
        className="about-bell-ly"
        d="M12 100 C 40 98, 55 90, 70 72 C 90 40, 110 18, 160 16 C 210 18, 230 40, 250 72 C 265 90, 280 98, 308 100"
        fill="none"
      />
      <path
        className="about-bell-ty"
        d="M12 102 C 45 100, 60 88, 80 58 C 100 28, 125 12, 160 10 C 195 12, 220 28, 240 58 C 260 88, 275 100, 308 102"
        fill="none"
      />
      <line x1="12" y1="108" x2="308" y2="108" className="about-bell-axis" />
      <text x="20" y="118" className="about-bell-label">1</text>
      <text x="90" y="118" className="about-bell-label">2</text>
      <text x="155" y="118" className="about-bell-label">3</text>
      <text x="220" y="118" className="about-bell-label">4</text>
      <text x="290" y="118" className="about-bell-label">5</text>
    </svg>
  );
}
