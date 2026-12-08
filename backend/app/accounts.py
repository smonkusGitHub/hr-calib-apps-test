"""Administrator account management and per-account scope explanations.

Application access comes only from these administrator-maintained accounts and team
grants. Imported names, emails or role columns never grant or change permissions.
"""
from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .access import visible_employee_ids
from .models import AccessAudit, AppUser, CalibrationSession, Employee, SessionMember, TeamGrant

ROLES = ("manager", "hr_partner", "administrator")
# invited_by marker for accounts created by automatic default manager access (no schema change).
DEFAULT_ACCESS_MARK = "default-manager-access"


def scope_status(db: Session, user: AppUser) -> dict:
    """Why an account sees what it sees. Never broadens access; only explains it."""
    count = len(visible_employee_ids(db, user))
    if user.role == "administrator":
        status = "ok" if count else "no_data"
    elif not user.employee_id:
        status = "no_employee_mapping"
    elif not (employee := db.get(Employee, user.employee_id)) or not employee.active:
        status = "mapped_employee_not_current"
    elif user.role == "hr_partner" and not db.scalar(select(TeamGrant.id).where(TeamGrant.user_id == user.id).limit(1)):
        status = "no_team_grants"
    elif not count:
        status = "no_reports" if user.role == "manager" else "grants_have_no_current_employees"
    else:
        status = "ok"
    return {"status": status, "employee_count": count}


def account_rows(db: Session, actor: AppUser) -> list[dict]:
    users = list(db.scalars(select(AppUser).order_by(AppUser.role, AppUser.id)))
    grants = list(db.scalars(select(TeamGrant).order_by(TeamGrant.id)))
    wanted = {u.employee_id for u in users if u.employee_id} | {g.manager_employee_id for g in grants}
    people = {e.employee_id: e for e in db.scalars(select(Employee).where(Employee.employee_id.in_(wanted)))} if wanted else {}
    by_user: dict[str, list[dict]] = {}
    for grant in grants:
        manager = people.get(grant.manager_employee_id)
        by_user.setdefault(grant.user_id, []).append({
            "manager_employee_id": grant.manager_employee_id,
            "manager_name": manager.employee_name if manager else None,
            "manager_current": bool(manager and manager.active),
            "can_calibrate": grant.can_calibrate,
        })
    rows = []
    for user in users:
        employee = people.get(user.employee_id) if user.employee_id else None
        rows.append({
            "id": user.id, "object_id": user.object_id, "role": user.role, "active": user.active,
            "employee_id": user.employee_id,
            "employee_name": employee.employee_name if employee else None,
            # Workforce contact email, for the administrator's account search only; never grants access.
            "employee_email": employee.email if employee else None,
            "employee_current": bool(employee and employee.active),
            "is_self": user.id == actor.id,
            "grants": by_user.get(user.id, []),
            # Explicitly assigned manager scopes. scope.employee_count is distinct visible records,
            # so overlapping proxy teams are never double-counted.
            "proxy_count": len(by_user.get(user.id, [])),
            "default_access": user.invited_by == DEFAULT_ACCESS_MARK,
            "calibration_locked": user.calibration_locked,
            # For deactivated records only: removing the record would let this person back in through
            # default manager access at their next sign-in (they are mapped and current).
            "regains_default_access_if_removed": (not user.active) and _regains(db, user),
            "scope": scope_status(db, user) if user.active else {"status": "inactive", "employee_count": 0},
        })
    return rows


def _require_mapping(db: Session, role: str, employee_id: str | None) -> None:
    if role != "administrator" and not employee_id:
        raise HTTPException(422, "An employee mapping is required for managers and HR partners")
    if employee_id:
        employee = db.get(Employee, employee_id)
        if not employee or not employee.active:
            raise HTTPException(422, "Choose a current employee for the mapping")


def update_account(db: Session, actor: AppUser, user_id: str, changes: dict) -> AppUser:
    """Apply role / employee mapping / active changes. Caller commits."""
    user = db.get(AppUser, user_id)
    if not user:
        raise HTTPException(404, "Account not found")
    if user.id == actor.id and (("role" in changes and changes["role"] != user.role)
                                or ("active" in changes and not changes["active"])):
        raise HTTPException(409, "You cannot change your own role or deactivate your own account")
    role = changes.get("role", user.role)
    employee_id = changes["employee_id"] if "employee_id" in changes else user.employee_id
    if role not in ROLES:
        raise HTTPException(422, "Choose a valid role")
    if role == "administrator" and user.calibration_locked:
        raise HTTPException(409, "Unlock calibration before making this account an administrator")
    if changes.get("active", user.active):
        _require_mapping(db, role, employee_id)
    elif employee_id and not db.get(Employee, employee_id):
        raise HTTPException(422, "Employee mapping not found")
    if employee_id and db.scalar(select(AppUser.id).where(
            AppUser.employee_id == employee_id, AppUser.id != user.id, AppUser.active.is_(True))):
        raise HTTPException(409, "Another active account is already mapped to this employee")

    if "employee_id" in changes:
        from .identity_mappings import require_matching_identity
        require_matching_identity(db, employee_id, user.object_id)
    before = {"role": user.role, "employee_id": user.employee_id, "active": user.active}
    user.role, user.employee_id = role, employee_id
    if "active" in changes:
        user.active = bool(changes["active"])
    removed = []
    # Proxy grants apply to active managers and HR partners. Remove them on deactivation or a change to
    # administrator, so a later reactivation or role change never silently restores old team scope.
    if not user.active or user.role not in {"manager", "hr_partner"}:
        removed = list(db.scalars(select(TeamGrant.manager_employee_id).where(TeamGrant.user_id == user.id)))
        if removed:
            db.execute(delete(TeamGrant).where(TeamGrant.user_id == user.id))
    after = {"role": user.role, "employee_id": user.employee_id, "active": user.active}
    changed = {key: {"previous": before[key], "new": after[key]} for key in after if before[key] != after[key]}
    if changed and user.invited_by == DEFAULT_ACCESS_MARK:
        # An administrator has now configured this account explicitly; it no longer depends on the
        # default-access switch (a deactivation stays a revocation either way).
        user.invited_by = actor.id
    if changed or removed:
        db.add(AccessAudit(actor_id=actor.id, action="update_account", target_id=user.id,
                           detail={"changed": changed, "removed_team_grants": sorted(removed)}))
    return user


def _regains(db: Session, user: AppUser) -> bool:
    from .default_access import would_receive_default_access
    return would_receive_default_access(db, user.tenant_id, user.object_id, ignoring_user_id=user.id)


LOCKABLE_ROLES = ("manager", "hr_partner")


def set_calibration_lock(db: Session, actor: AppUser, user_id: str, locked: bool) -> AppUser:
    """Lock or unlock calibration changes for a manager or HR partner account. Caller commits.

    Separate from deactivation: the account keeps signing in and reading. The flag lives on the account
    record, so it survives sign-in, identity-mapping imports, deactivation/reactivation and default access.
    """
    user = db.get(AppUser, user_id)
    if not user:
        raise HTTPException(404, "Account not found")
    if user.role not in LOCKABLE_ROLES:
        raise HTTPException(409, "Only manager and HR partner accounts can be locked")
    if user.calibration_locked != locked:
        user.calibration_locked = locked
        db.add(AccessAudit(actor_id=actor.id, action="calibration_lock" if locked else "calibration_unlock",
                           target_id=user.id, detail={"role": user.role, "employee_id": user.employee_id}))
    return user


REMOVE_CONFIRMATION = "REMOVE"


def remove_account(db: Session, actor: AppUser, user_id: str, confirmation: str) -> dict:
    """Permanently remove a deactivated account record. Caller commits.

    Calibration history keeps the actor name recorded at the time, and identity mappings are kept.
    Team grants and saved-view memberships go with the account. Archived saved views it owned move to the
    acting administrator so their history stays intact; active saved views must be archived first.
    With DEFAULT_MANAGER_ACCESS on, a mapped and current employee gets a new default manager account at
    their next sign-in once the record is gone: the result reports this, and the administrator was warned.
    """
    user = db.get(AppUser, user_id)
    if not user:
        raise HTTPException(404, "Account not found")
    if user.id == actor.id:
        raise HTTPException(409, "You cannot remove your own account")
    if user.active:
        raise HTTPException(409, "Deactivate the account before removing it")
    if confirmation != REMOVE_CONFIRMATION:
        raise HTTPException(422, f"Type {REMOVE_CONFIRMATION} to confirm")
    active_views = db.scalar(select(func.count()).select_from(CalibrationSession).where(
        CalibrationSession.owner_id == user.id, CalibrationSession.active.is_(True))) or 0
    if active_views:
        raise HTTPException(409, f"This account owns {active_views} active saved view(s). Archive them before removing the account")
    archived = list(db.scalars(select(CalibrationSession).where(CalibrationSession.owner_id == user.id)))
    for view in archived:
        view.owner_id = actor.id
    memberships = db.execute(delete(SessionMember).where(SessionMember.user_id == user.id)).rowcount or 0
    grants = sorted(db.scalars(select(TeamGrant.manager_employee_id).where(TeamGrant.user_id == user.id)))
    db.execute(delete(TeamGrant).where(TeamGrant.user_id == user.id))
    regains = _regains(db, user)
    db.add(AccessAudit(actor_id=actor.id, action="remove_account", target_id=user.id, detail={
        "role": user.role, "employee_id": user.employee_id, "default_access": user.invited_by == DEFAULT_ACCESS_MARK,
        "calibration_locked": user.calibration_locked,
        "regains_default_access": regains, "archived_views_reassigned": len(archived),
        "session_memberships_removed": memberships, "team_grants_removed": grants}))
    db.delete(user)
    return {"id": user_id, "regains_default_access": regains}


def _like_term(term: str) -> str:
    """Treat %, _ and \\ in the search box as literal text, not SQL wildcards."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def search_people(db: Session, query: str, limit: int = 25, managers_only: bool = False) -> dict:
    """Search every current employee by name or employee ID (administrators only).

    Each word must match the name or ID. Returns one page of results plus the total number of
    matches, so the screen can say "showing 25 of 140 - keep typing" instead of silently truncating.
    """
    managers = select(Employee.manager_employee_id).where(
        Employee.active.is_(True), Employee.manager_employee_id.is_not(None))
    conditions = [Employee.active.is_(True)]
    if managers_only:
        conditions.append(Employee.employee_id.in_(managers))
    for term in query.split():
        pattern = _like_term(term)
        conditions.append(Employee.employee_name.ilike(pattern, escape="\\") | Employee.employee_id.ilike(pattern, escape="\\"))
    total = db.scalar(select(func.count()).select_from(Employee).where(*conditions)) or 0
    rows = list(db.scalars(select(Employee).where(*conditions)
                           .order_by(Employee.employee_name, Employee.employee_id).limit(limit)))
    with_reports = set(db.scalars(managers.where(Employee.manager_employee_id.in_([e.employee_id for e in rows]))))
    from .identity_mappings import mapped_object_ids
    identities = mapped_object_ids(db, [e.employee_id for e in rows])
    return {"total": total, "people": [
        {"employee_id": e.employee_id, "name": e.employee_name, "department": e.department,
         "position_title": e.position_title, "has_reports": e.employee_id in with_reports,
         "entra_object_id": identities.get(e.employee_id)} for e in rows]}


def require_grantable_manager(db: Session, manager_employee_id: str) -> None:
    """An HR team grant must name a current employee who has at least one current report."""
    manager = db.get(Employee, manager_employee_id)
    if not manager or not manager.active:
        raise HTTPException(422, "Team manager not found")
    if not db.scalar(select(Employee.employee_id).where(
            Employee.manager_employee_id == manager_employee_id, Employee.active.is_(True)).limit(1)):
        raise HTTPException(422, "Choose a manager who has current reports; this person has no team to grant")
