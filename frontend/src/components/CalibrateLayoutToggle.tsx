import { useEffect, useRef, useState } from "react";
import { useApp } from "../context";

/** Calibrate ↔ Comparison toggle shown on the canvas (not in the search/filter bar). */
export function CalibrateLayoutToggle() {
  const { view, setView, simplePills=false, setSimplePills } = useApp();
  const [helpOpen, setHelpOpen] = useState(false);
  const help = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!helpOpen) return;
    const outside = (e: PointerEvent) => { if (!help.current?.contains(e.target as Node)) setHelpOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [helpOpen]);
  if (view !== "matrix" && view !== "compare") return null;
  return (
    <>
    <nav className="seg-nav" aria-label="Calibrate layout" style={{ flex: "0 0 auto" }}>
      <button
        type="button"
        className={`seg-btn${view === "matrix" ? " on" : ""}`}
        onClick={() => setView("matrix")}
      >
        Calibrate
      </button>
      <button
        type="button"
        className={`seg-btn${view === "compare" ? " on" : ""}`}
        title="Meeting layout for multi-manager calibration"
        onClick={() => setView("compare")}
      >
        Comparison
      </button>
    </nav>
    <div className="calibrate-help" ref={help} onKeyDown={e => { if(e.key === "Escape") setHelpOpen(false); }}>
      <button type="button" className="calibrate-help-button" aria-label="How to calibrate" aria-expanded={helpOpen} onClick={() => setHelpOpen(!helpOpen)}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.4"/><path d="M10 9v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><circle cx="10" cy="6" r="1" fill="currentColor"/></svg>
      </button>
      {helpOpen ? <div className="calibrate-help-note" role="note">{view === "compare" ? "Drag a pill up or down to change the rating. Click a cell to expand it." : "Drag a card into another column to change the rating."} You can also use Edit rating in the employee details.</div> : null}
    </div>
    {setSimplePills ? <div className="pill-view-toggle"><span className={!simplePills?"active":""}>Detail</span><button type="button" role="switch" aria-label="Simple view" aria-checked={simplePills} onClick={()=>setSimplePills(!simplePills)}><span/></button><span className={simplePills?"active":""}>Simple</span></div> : null}
    </>
  );
}
