import { useState } from "react";
import { CategoryBandSettings } from "./CategoryBandSettings";
import { CompanyAccess } from "./CompanyAccess";
import { CompanyActivity } from "./CompanyActivity";
import { ContentEditor } from "./ContentEditor";
import { ExtractDataViewer } from "./ExtractDataViewer";
import { ExtractLoader } from "./ExtractLoader";
import { LockAccess } from "./LockAccess";
import { ThemeConfigTabContent } from "./ThemeConfigTab";

// Company (Microsoft Entra) Configure screen. Only rendered for administrators; every
// section's API also requires an administrator on the server.
export const COMPANY_SECTIONS = [
  ["data", "Data", "Workforce & PDP"],
  ["view-data", "View data", "Extracts & columns"],
  ["reviews", "Reviews", "Years & comparisons"],
  ["categories", "Categories & bands", "Age, tenure & groupings"],
  ["theme", "Theme & colours", "Appearance & highlights"],
  ["definitions", "Definitions", "Rating labels & guidance"],
  ["access", "Access", "Accounts & HR teams"],
  ["lock-access", "Lock access", "Calibration locks"],
  ["activity", "Activity", "Changes & audit"],
] as const;
type Section = typeof COMPANY_SECTIONS[number][0];

function SectionContent({ section, onViewCalibration }: { section: Section; onViewCalibration: (cycleId?: string) => void }) {
  switch (section) {
    case "categories": return <CategoryBandSettings />;
    // Configure is only opened for administrators; the server also requires an administrator.
    case "theme": return <ThemeConfigTabContent role="administrator" />;
    case "definitions": return <ContentEditor kind="definitions" />;
    case "view-data": return <ExtractDataViewer />;
    case "access": return <CompanyAccess />;
    case "lock-access": return <LockAccess />;
    case "activity": return <CompanyActivity />;
    case "data":
    case "reviews": return <ExtractLoader key={section} section={section} onViewCalibration={onViewCalibration} />;
  }
}

export function CompanyConfiguration({ onViewCalibration }: { onViewCalibration: (cycleId?: string) => void }) {
  const [section, setSection] = useState<Section>("data");
  return <div className="configuration-page">
    <div className="configuration-heading"><div><span className="section-kicker">Organisation settings</span><h1>Configure</h1><p>Manage shared data, review years, appearance and who can see each team.</p></div></div>
    <div className="configuration-layout">
      <aside className="configuration-sections" aria-label="Configuration sections">
        {COMPANY_SECTIONS.map(([key, label, detail]) => <button key={key} className={section === key ? "selected" : ""} aria-pressed={section === key} onClick={() => setSection(key)}><strong>{label}</strong><span>{detail}</span></button>)}
      </aside>
      <div className="configuration-content"><SectionContent section={section} onViewCalibration={onViewCalibration} /></div>
    </div>
  </div>;
}
