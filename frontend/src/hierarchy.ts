import type { Employee } from "./types";

/**
 * Reporting-hierarchy helpers over the employees the server already authorised. They only ever narrow
 * that list; they never add people, so filtering, grouping and proxy perspectives cannot grant access.
 * Hierarchy is keyed by stable employee IDs, never by display names.
 *
 * The server's ancestor_ids lists only ancestors the viewer may see, so a manager's own record (or a
 * proxied manager) never appears there. Walking each authorised employee's manager_employee_id through
 * the authorised rows reaches that root anyway, without the API revealing anyone new.
 *
 * In a saved view, people hidden with Self keep their place in the structure: the API keeps their ID as
 * their reports' manager and in ancestor_ids (with the view's root), but never sends their own record.
 * managerChain therefore continues through a manager who is not displayed by appending ancestor_ids.
 */
type HierarchyRow = Pick<Employee, "employee_id"> & { manager_employee_id?: string | null; ancestor_ids?: string[] };
export type ParentIndex = Map<string, string | null>;

/** Direct manager of every authorised employee, by employee ID. */
export function parentIndex(rows: HierarchyRow[]): ParentIndex {
  return new Map(rows.map((e) => [e.employee_id, e.manager_employee_id ?? null]));
}

/** Manager IDs above an employee, nearest first, ending at the first manager outside the authorised rows. */
export function managerChain(e: HierarchyRow, index?: ParentIndex): string[] {
  const chain: string[] = [];
  const seen = new Set([e.employee_id]);
  let current = e.manager_employee_id ?? null;
  while (current && !seen.has(current)) {
    chain.push(current);
    seen.add(current);
    if (!index?.has(current)) break;
    current = index.get(current) ?? null;
  }
  for (const id of e.ancestor_ids || []) if (!seen.has(id)) { chain.push(id); seen.add(id); }
  return chain;
}

/** True when the employee reports to the manager at any level (not the manager themselves). */
export function isDescendantOf(e: HierarchyRow, managerId: string, index?: ParentIndex): boolean {
  return e.employee_id !== managerId && managerChain(e, index).includes(managerId);
}

/** "Manager plus descendants": the manager's own record (if authorised) and everyone below them. */
export function inManagerTeam(e: HierarchyRow, managerId: string, index?: ParentIndex): boolean {
  return e.employee_id === managerId || isDescendantOf(e, managerId, index);
}

/** Managers that appear above authorised employees, by stable ID, labelled with the name from the data. */
export function managerChoices(rows: Employee[]): { v: string; l: string }[] {
  const names = new Map<string, string>();
  for (const e of rows) if (e.manager_employee_id && !names.has(e.manager_employee_id)) names.set(e.manager_employee_id, e.reports_to);
  for (const e of rows) names.set(e.employee_id, e.employee_name);
  const index = parentIndex(rows);
  const managers = new Set(rows.flatMap((e) => managerChain(e, index)));
  return [...managers].filter((id) => names.has(id))
    .map((id) => ({ v: id, l: names.get(id)! }))
    .sort((a, b) => a.l.localeCompare(b.l) || a.v.localeCompare(b.v));
}

/**
 * "Direct report and descendants" group for an employee under a root manager: the ID of the root's
 * direct report who heads their branch (the employee themselves when they report directly to the root),
 * or null when the employee is outside the root's team.
 */
export function directReportHead(e: HierarchyRow, rootId: string, index?: ParentIndex): string | null {
  if (e.employee_id === rootId) return null;
  if (e.manager_employee_id === rootId) return e.employee_id;
  const chain = managerChain(e, index);
  const at = chain.indexOf(rootId);
  return at > 0 ? chain[at - 1] : null;
}

export const OUTSIDE_ROOT_GROUP = "Outside the selected team";

/** One Comparison column from GET /api/comparison-groups: a direct report of an effective team root. */
export interface ComparisonGroup { head_id: string; name: string; hidden: boolean; is_root?: boolean }
/** Server grouping from authorised hierarchy metadata; members maps each visible employee ID to a head ID. */
export interface ComparisonGroups { groups: ComparisonGroup[]; members: Record<string, string> }
export interface DirectReportColumn<T> { key: string; label: string; hidden: boolean; people: T[] }

const UNGROUPED_KEY = "__outside__";

/**
 * "Direct reports plus descendants" columns from the server grouping. Columns follow the effective View
 * settings and proxy scopes, not a Comparison-only manager choice, and only columns with at least one of
 * the given (already filtered) rows appear. A head hidden in the saved view keeps their named column;
 * their own record is never in the rows, so it adds no pill and nothing to the column's figures.
 */
export function directReportColumns<T extends HierarchyRow>(rows: T[], grouping: ComparisonGroups): DirectReportColumn<T>[] {
  const columns = new Map<string, DirectReportColumn<T>>();
  for (const group of grouping.groups) columns.set(group.head_id, { key: group.head_id, label: group.name, hidden: group.hidden, people: [] });
  const outside: DirectReportColumn<T> = { key: UNGROUPED_KEY, label: OUTSIDE_ROOT_GROUP, hidden: false, people: [] };
  for (const e of rows) {
    const head = grouping.members[e.employee_id];
    const column = head ? columns.get(head) : undefined;
    (column ?? outside).people.push(e);
  }
  return [...columns.values(), outside].filter((column) => column.people.length > 0);
}

/** Group label for "Direct report and descendants": the heading direct report's name. */
export function directReportGroupLabel(e: Employee, rootId: string | null, names: Map<string, string>, index?: ParentIndex): string {
  if (!rootId) return OUTSIDE_ROOT_GROUP;
  const head = directReportHead(e, rootId, index);
  return head ? names.get(head) || head : OUTSIDE_ROOT_GROUP;
}
