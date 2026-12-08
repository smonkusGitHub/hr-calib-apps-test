import { ThemeSettings } from "./ThemeSettings";

/** Company-mode Configure tab for the shared "Theme & colours" settings (administrators only). */
export function ThemeConfigTabButton({ role, selected, onSelect }: { role: string; selected: boolean; onSelect: () => void }) {
  if (role !== "administrator") return null;
  return <button className={selected ? "selected" : ""} aria-pressed={selected} onClick={onSelect}><strong>Theme &amp; colours</strong><span>Appearance &amp; highlights</span></button>;
}

export function ThemeConfigTabContent({ role }: { role: string }) {
  return role === "administrator" ? <ThemeSettings /> : null;
}
