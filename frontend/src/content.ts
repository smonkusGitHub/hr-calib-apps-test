import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { SCALE, DEFINITION_PRACTICE } from "./constants";
import type { Data } from "@puckeditor/core";

export type ContentBlock = { kind: "heading" | "paragraph" | "image" | "callout"; text: string; image: string };
export type ContentTab = { id: string; label: string; blocks: ContentBlock[]; page?: Data | null };
export type Definition = { v: number; label: string; def_text: string; practice: string; values: string; team: string; leadership: string; performance: string };
export type Content = { revision: number; tabs: ContentTab[]; definitions: Definition[] };
export const defaultDefinitions: Definition[] = SCALE.map(s => ({ v: s.v, label: s.label, def_text: s.def, practice: s.practice, ...DEFINITION_PRACTICE[s.v] }));
export function applyDefinitions(definitions: Definition[]) {
  for (const d of definitions.length ? definitions : defaultDefinitions) {
    const point = SCALE.find(s => s.v === d.v);
    if (point) Object.assign(point, { label: d.label, def: d.def_text, practice: d.practice });
    DEFINITION_PRACTICE[d.v] = { values: d.values, team: d.team, leadership: d.leadership, performance: d.performance };
  }
}
export function useDefinitions() {
  const [, refresh] = useState(0);
  useEffect(() => {
    let alive = true;
    apiRequest("/content/definitions").then(r => r.json()).then((c: Content) => {
      if (alive && Array.isArray(c.definitions)) { applyDefinitions(c.definitions); refresh(v => v + 1); }
    }).catch(() => {});
    const update = () => refresh(v => v + 1);
    window.addEventListener("definitions-published", update);
    return () => { alive = false; window.removeEventListener("definitions-published", update); };
  }, []);
}
