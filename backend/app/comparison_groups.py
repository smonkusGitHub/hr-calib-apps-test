"""Comparison "direct reports plus descendants" grouping from authorised hierarchy metadata.

Each direct report of an effective team root heads one group containing every visible employee
beneath them at any depth. Groups come from the reporting hierarchy, not from the visible employee
list, so a direct report hidden in a saved view keeps their group (by name only) while their own
record, ratings and evidence stay out of the response.

Effective roots, in order of precedence:
  1. an explicit proxy perspective root (validated against the account's team roots);
  2. the saved view's manager;
  3. every team root the account holds (native team and proxy grants), keeping only the topmost so
     overlapping grants never duplicate anyone; administrators use the top of the hierarchy.

Nothing here widens access: members are only employees the viewer can already see, and group heads
lie on the reporting path between a visible member and an authorised root.
"""
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .access import authorized_session, session_root_allowed, team_roots, visible_employee_ids
from .models import AppUser, Employee


def _active_hierarchy(db: Session) -> tuple[dict[str, str | None], dict[str, str]]:
    parents: dict[str, str | None] = {}
    names: dict[str, str] = {}
    for employee_id, manager_id, name in db.execute(
        select(Employee.employee_id, Employee.manager_employee_id, Employee.employee_name).where(Employee.active.is_(True))
    ):
        parents[employee_id] = manager_id
        names[employee_id] = name
    # A manager outside the active hierarchy ends the chain.
    return {k: (v if v in parents else None) for k, v in parents.items()}, names


def _chain(employee_id: str, parents: dict[str, str | None]) -> list[str]:
    """The employee followed by their managers, nearest first."""
    chain, seen, current = [], set(), employee_id
    while current is not None:
        if current in seen:
            raise HTTPException(409, "Reporting hierarchy contains a cycle")
        seen.add(current)
        chain.append(current)
        current = parents.get(current)
    return chain


def _effective_roots(db: Session, user: AppUser, session_id: str | None, root: str | None,
                     parents: dict[str, str | None]) -> set[str]:
    if root is not None:
        if root not in parents or not session_root_allowed(db, user, root):
            raise HTTPException(404, "Team not found")
        if session_id:
            session = authorized_session(db, user, session_id)
            if root != session.manager_employee_id and session.manager_employee_id not in _chain(root, parents)[1:]:
                raise HTTPException(404, "Team not found")
        return {root}
    if session_id:
        return {authorized_session(db, user, session_id).manager_employee_id}
    if user.role == "administrator":
        return {employee_id for employee_id, manager_id in parents.items() if manager_id is None}
    roots = {r for r in team_roots(db, user) if r in parents}
    # Keep only the topmost roots: a root inside another root's team is already covered.
    return {r for r in roots if not roots.intersection(_chain(r, parents)[1:])}


def comparison_groups(db: Session, user: AppUser, session_id: str | None = None, root: str | None = None) -> dict:
    visible = visible_employee_ids(db, user, session_id)   # also rejects inactive accounts and foreign sessions
    parents, names = _active_hierarchy(db)
    roots = _effective_roots(db, user, session_id, root, parents)
    members: dict[str, str] = {}
    heads: set[str] = set()
    for employee_id in sorted(visible):
        if employee_id not in parents:
            continue
        chain = _chain(employee_id, parents)
        at = next((i for i, node in enumerate(chain) if node in roots), None)
        if at is None:
            continue                                         # outside the effective roots (e.g. another perspective)
        if at == 0:
            if root is not None:
                continue                                     # a perspective shows the team below the root only
            head = employee_id                               # a visible root (administrator top level) groups itself
        else:
            head = chain[at - 1]
        members[employee_id] = head
        heads.add(head)
    groups = [{"head_id": head, "name": names[head], "hidden": head not in visible, "is_root": head in roots}
              for head in heads]
    groups.sort(key=lambda g: (g["name"].casefold(), g["head_id"]))
    return {"groups": groups, "members": members}
