"""One visibility policy for employee reads, writes, aggregates and sessions."""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AppUser, CalibrationSession, Employee, SessionExclusion, SessionMember, TeamGrant


def hierarchy_metrics(db: Session) -> dict[str, dict[str, int]]:
    """Counts for account/team selection, without loading assessment evidence."""
    children: dict[str, list[str]] = {}
    ids = []
    for employee_id, manager_id in db.execute(select(Employee.employee_id, Employee.manager_employee_id).where(Employee.active.is_(True))):
        ids.append(employee_id)
        children.setdefault(manager_id, []).append(employee_id)
    result = {}
    for root in ids:
        found: dict[str, int] = {}
        pending = [(child, 1) for child in children.get(root, [])]
        while pending:
            child, depth = pending.pop()
            if child == root:
                raise HTTPException(409, "Reporting hierarchy contains a cycle")
            if child not in found:
                found[child] = depth
                pending.extend((node, depth + 1) for node in children.get(child, []))
        result[root] = {"employee_count": len(found), "reporting_levels": max(found.values(), default=0)}
    return result


def descendants(db: Session, root: str) -> set[str]:
    children: dict[str, set[str]] = {}
    for employee_id, manager_id in db.execute(select(Employee.employee_id, Employee.manager_employee_id).where(Employee.active.is_(True))):
        if manager_id:
            children.setdefault(manager_id, set()).add(employee_id)
    found: set[str] = set()
    pending = list(children.get(root, set()))
    while pending:
        current = pending.pop()
        if current == root:
            raise HTTPException(409, "Reporting hierarchy contains a cycle")
        if current not in found:
            found.add(current)
            pending.extend(children.get(current, set()))
    return found


def scoped_team_counts(db: Session, allowed: set[str], hidden: set[str]) -> dict[str, dict[str, int]]:
    """Count only authorised descendants, retaining paths through withheld managers."""
    parents = dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id).where(Employee.active.is_(True))).all())
    result = {employee_id: {"descendant_count": 0, "visible_descendant_count": 0} for employee_id in allowed}
    for employee_id in allowed:
        seen = {employee_id}
        parent = parents.get(employee_id)
        while parent:
            if parent in seen:
                raise HTTPException(409, "Reporting hierarchy contains a cycle")
            seen.add(parent)
            if parent in result:
                result[parent]["descendant_count"] += 1
                if employee_id not in hidden:
                    result[parent]["visible_descendant_count"] += 1
            parent = parents.get(parent)
    return result


def team_roots(db: Session, user: AppUser, *, write: bool = False) -> set[str]:
    """Managers whose descendants this account may see (or calibrate, with write=True).

    Managers always have their own team. Managers and HR partners also have administrator-assigned
    proxy grants: a selected manager's complete descendant team, view-only or with calibration.
    """
    if not user.active:
        return set()
    roots: set[str] = set()
    if user.role == "manager" and user.employee_id:
        roots.add(user.employee_id)
    if user.role in {"manager", "hr_partner"}:
        stmt = select(TeamGrant.manager_employee_id).where(TeamGrant.user_id == user.id)
        if write:
            stmt = stmt.where(TeamGrant.can_calibrate.is_(True))
        roots.update(db.scalars(stmt))
    return roots


def authorized_session(db: Session, user: AppUser, session_id: str, *, manage: bool = False) -> CalibrationSession:
    stmt = select(CalibrationSession).where(CalibrationSession.id == session_id).execution_options(populate_existing=True)
    if manage:
        stmt = stmt.with_for_update()
    session = db.scalar(stmt)
    if not session or not session.active or not user.active:
        raise HTTPException(404, "Session not found")
    if user.role == "administrator" or session.owner_id == user.id:
        return session
    member = db.scalar(select(SessionMember).where(
        SessionMember.session_id == session_id, SessionMember.user_id == user.id,
    ))
    if member is None or (manage and not member.can_manage):
        raise HTTPException(404, "Session not found")
    return session


CALIBRATION_LOCKED_MESSAGE = ("Calibration is locked for your account by an administrator. "
                              "You can still view, filter and export, but not change ratings, rationale, reasons or review eligibility.")


def require_calibration_unlocked(user: AppUser) -> None:
    """Refuse every calibration change from a locked account, whatever team, proxy or saved view it uses."""
    if user.calibration_locked:
        raise HTTPException(403, CALIBRATION_LOCKED_MESSAGE)


def visible_employee_ids(
    db: Session, user: AppUser, session_id: str | None = None, *, write: bool = False,
) -> set[str]:
    if not user.active:
        raise HTTPException(403, "Access has been revoked")
    if write and user.calibration_locked:
        # One place for every write scope: overrides native teams, proxy grants and saved views.
        # Reading (write=False) is unchanged, so the account can still view, filter and export.
        return set()
    if user.role == "administrator":
        allowed = set(db.scalars(select(Employee.employee_id).where(Employee.active.is_(True))))
    else:
        allowed: set[str] = set()
        for root in team_roots(db, user, write=write):
            allowed.update(descendants(db, root))
        # Even a proxy grant must never reveal the signed-in person's own assessment.
        allowed.discard(user.employee_id)
    if session_id:
        session = authorized_session(db, user, session_id)
        allowed.intersection_update(descendants(db, session.manager_employee_id))
        allowed.difference_update(db.scalars(select(SessionExclusion.employee_id).where(
            SessionExclusion.session_id == session_id,
        )))
    return allowed


def structural_ancestor_ids(db: Session, user: AppUser, session_id: str | None = None) -> set[str]:
    """Employee IDs a payload may list in ancestor_ids so the hierarchy can be traversed.

    Outside a saved view this is the viewer's authorised set (unchanged behaviour). Inside a saved view it
    also keeps people hidden by the view's exclusions and the view's own root manager, so their authorised
    descendants can still be found and grouped. These are IDs only: hidden people's records, ratings and
    evidence are never returned, and nobody outside the viewer's authorised scope is added.
    """
    base = visible_employee_ids(db, user)
    if not session_id:
        return base
    session = authorized_session(db, user, session_id)
    return (base & descendants(db, session.manager_employee_id)) | {session.manager_employee_id}


def selectable_managers(db: Session, user: AppUser) -> set[str]:
    """Managers this account may choose as a proxy perspective or a saved session's manager.

    Administrators: every current manager. Managers and HR partners: each authorised team root plus every
    manager with current reports below it, at any depth, de-duplicated across overlapping grants. Built from
    the reporting hierarchy, independent of saved-view hiding. Choosing one only narrows the view: reads,
    writes, own-record exclusion, view-only grants and calibration locks still come from visible_employee_ids.
    """
    if not user.active:
        return set()
    rows = list(db.execute(select(Employee.employee_id, Employee.manager_employee_id).where(Employee.active.is_(True))))
    managers = {manager_id for _, manager_id in rows if manager_id}
    if user.role == "administrator":
        return {employee_id for employee_id, _ in rows if employee_id in managers}
    choices: set[str] = set()
    for root in team_roots(db, user):
        choices.add(root)
        choices.update(descendants(db, root) & managers)
    return choices


def session_root_allowed(db: Session, user: AppUser, root: str) -> bool:
    return user.role == "administrator" or root in selectable_managers(db, user)
