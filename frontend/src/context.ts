import type {BoardArrangement} from "./boardArrangement";
import { createContext, useContext, type MutableRefObject, type MouseEvent } from "react";
import type { DashTab, Dim, Employee, FilterRow, GroupField, MovementKey, View } from "./types";
import type { Movement } from "./selectors";
import type { ComparisonGroups } from "./hierarchy";

export interface TipState {
  kind: "def" | "person";
  x: number;
  y: number;
  badge: string;
  label: string;
  def?: string;
  practice?: string;
  role?: string;
  level?: string;
  manager?: string;
  ly?: string;
  cy?: string;
  movement?: Movement;
  color?: string;
  ink?: string;
}

export interface ReportSeed {
  /** Employee ids to seed the briefing list (already scoped by the chart). */
  ids: string[];
  /** Chips describing the chart list (e.g. Emerging performer, Highest performers). */
  chips: string[];
}

export interface OverlayState {
  calibrated: boolean;
  target: boolean;
  org: boolean;
  ly: boolean;
  leader?: boolean;
  self?: boolean;
}

export interface AppCtx {
  boardArrangement?: BoardArrangement;
  setBoardArrangement?: (arrangement:BoardArrangement)=>void;
  simplePills?: boolean;
  setSimplePills?: (simple:boolean)=>void;
  employees: Employee[];
  sessionId: string | null;
  cycleId?: string | null;
  targetDistribution?: number[] | null;
  targetCycleName?: string | null;
  detailError?: string | null;
  retryDetails?: () => void;
  view: View;
  setView: (v: View) => void;
  /** True once the current About guide version has been acknowledged. */
  aboutAcknowledged: boolean;
  /** Persist acknowledgement and unlock working modules. */
  acknowledgeAbout: (nextView?: View) => void;
  /** Brief notice when a locked module was requested before acknowledgement. */
  aboutGateNotice: boolean;
  clearAboutGateNotice: () => void;
  search: string;
  setSearch: (v: string) => void;
  group: GroupField;
  setGroup: (v: GroupField) => void;
  /** Fallback root for "Direct report and descendants" while server grouping is unavailable:
   * the proxied manager, else the signed-in manager, else the first authorised team. */
  hierarchyRoot: string | null;
  /** "Direct reports plus descendants" grouping from authorised hierarchy metadata (GET /comparison-groups). */
  comparisonGroups: ComparisonGroups | null;
  selectedId: string | null;
  select: (id: string | null) => void;
  drawerOpen: boolean;
  setDrawerOpen: (v: boolean) => void;
  drawerW: number | null;
  setDrawerW: (v: number | null) => void;
  filters: FilterRow[];
  filterDraft: FilterRow[];
  setFilterDraft: (v: FilterRow[]) => void;
  filterPanelOpen: boolean;
  setFilterPanelOpen: (v: boolean) => void;
  applyFilters: () => void;
  clearFilters: () => void;
  removeFilter: (id: string) => void;
  /** Context printed on PDF reports (review year, saved view or proxy, applied filter chips). */
  reportScope?: { reviewYear: string | null; view: string | null; filters: string[] };
  dashTab: DashTab;
  setDashTab: (v: DashTab) => void;
  dashMoveKey: MovementKey | null;
  setDashMoveKey: (v: MovementKey | null) => void;
  dashHighRating: number | null;
  setDashHighRating: (v: number | null) => void;
  dashLowRating: number | null;
  setDashLowRating: (v: number | null) => void;
  dashSharePct: boolean;
  setDashSharePct: (v: boolean) => void;
  hiddenCategories?: string[];
  setHiddenCategories?: (categories: string[]) => void;
  matrixExpand: string | null;
  setMatrixExpand: (v: string | null) => void;
  cell: string | null;
  setCell: (v: string | null) => void;
  d1: Dim;
  setD1: (v: Dim) => void;
  d3: Dim;
  setD3: (v: Dim) => void;
  ov: OverlayState;
  setOv: (v: OverlayState) => void;
  /** FILTER_FIELDS key used for Curve breakout overlays (department, manager, gender, …). */
  curveBreakField: string;
  setCurveBreakField: (v: string) => void;
  /** Which values of curveBreakField are drawn as overlay curves. */
  curveBreakOn: Record<string, boolean>;
  setCurveBreakOn: (v: Record<string, boolean>) => void;
  defsOpen: boolean;
  setDefsOpen: (v: boolean) => void;
  reportOpen: boolean;
  setReportOpen: (v: boolean) => void;
  reportSeed: ReportSeed | null;
  setReportSeed: (v: ReportSeed | null) => void;
  changesOpen: boolean;
  setChangesOpen: (v: boolean) => void;
  ratingMenu: boolean;
  setRatingMenu: (v: boolean) => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
  draft: string;
  setDraft: (v: string) => void;
  openSections: Record<string, boolean>;
  setOpenSections: (v: Record<string, boolean>) => void;
  dropTarget: string | null;
  setDropTarget: (v: string | null) => void;
  dragId: MutableRefObject<string | null>;
  tip: TipState | null;
  showDefTip: (ev: MouseEvent, badge: string, label: string, def: string, practice: string) => void;
  showPersonTip: (e: Employee, ev: MouseEvent) => void;
  hideTip: () => void;
  setRating: (id: string, val: number | null) => void;
  setEligibility?: (id: string, excluded: boolean, reason?: string) => Promise<void>;
  rationaleReason?: string;
  setRationaleReason?: (reason: string) => void;
  saveRationale: () => void;
  revert: (id: string) => void;
  scoped: Employee[];
  selected: Employee | null;
}

export const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const value = useContext(Ctx);
  if (!value) throw new Error("App context missing");
  return value;
}
