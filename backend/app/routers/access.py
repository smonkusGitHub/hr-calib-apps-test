from typing import Literal
from uuid import UUID, uuid4
from hashlib import sha256

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..access import authorized_session, descendants, scoped_team_counts, selectable_managers, session_root_allowed, visible_employee_ids
from ..auth import require_admin, require_user
from ..config import settings
from ..database import get_db
from ..models import AccessAudit, AppUser, CalibrationSession, Employee, SessionExclusion, SessionExclusionChoice, SessionMember, TeamGrant
from ..session_exclusions import choice_ids, choices_for, ensure_choices, sync_exclusions
from ..assessment_data import selected_cycle
from ..models import AppDataState

router = APIRouter(prefix="/api")


def audit(db, actor, action, target, detail=None):
    db.add(AccessAudit(actor_id=actor.id, action=action, target_id=target, detail=detail or {}))


class Invitation(BaseModel):
    tenant_id: UUID
    object_id: UUID
    employee_id: str | None = None
    role: Literal["manager", "hr_partner", "administrator"]


class GrantBody(BaseModel):
    manager_employee_id: str
    can_calibrate: bool = True


class SessionBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    manager_employee_id: str
    cycle_id: str | None = None


class MemberBody(BaseModel):
    user_id: str
    can_manage: bool = False


class ExclusionBody(BaseModel):
    hidden: bool
    scope: Literal["employee", "team"] = "employee"
    include_self: bool = True


class ExclusionChoiceBody(BaseModel):
    hide_self: bool
    hide_team: bool
    expected_revision: int | None = Field(default=None, ge=1)


class MappingFile(BaseModel):
    csv: str = Field(min_length=1, max_length=2_000_000)


class MappingCommit(MappingFile):
    sha256: str = Field(min_length=64, max_length=64)


class AccountChange(BaseModel):
    role: Literal["manager", "hr_partner", "administrator"] | None = None
    employee_id: str | None = Field(default=None, max_length=32)
    active: bool | None = None


@router.get("/me")
def me(user: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    from ..accounts import scope_status
    return {"id": user.id, "role": user.role, "employee_id": user.employee_id, "calibration_locked": user.calibration_locked,
            "scope": scope_status(db, user)}


@router.get("/admin/users")
def list_accounts(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..accounts import account_rows
    return account_rows(db, actor)


@router.patch("/admin/users/{user_id}")
def change_account(user_id: str, body: AccountChange, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..accounts import account_rows, update_account
    changes = {key: getattr(body, key) for key in body.model_fields_set if key == "employee_id" or getattr(body, key) is not None}
    user = update_account(db, actor, user_id, changes)
    db.commit()
    return next(row for row in account_rows(db, actor) if row["id"] == user.id)


@router.get("/admin/identity-mappings")
def identity_mapping_coverage(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..identity_mappings import coverage
    return coverage(db)


@router.post("/admin/identity-mappings/preview")
def preview_identity_mappings(body: MappingFile, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..identity_mappings import plan
    return plan(db, body.csv)


@router.post("/admin/identity-mappings/commit")
def commit_identity_mappings(body: MappingCommit, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..identity_mappings import commit
    return commit(db, actor, body.csv, body.sha256)


@router.get("/admin/people")
def people(q: str = Query(default="", max_length=100), limit: int = Query(default=25, ge=1, le=50),
           managers_only: bool = False, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..accounts import search_people
    return search_people(db, q.strip(), limit=limit, managers_only=managers_only)


@router.get("/teams")
def teams(actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    from ..access import hierarchy_metrics
    metrics = hierarchy_metrics(db)
    # Authorised team roots plus every manager below them (administrators: every manager). Navigation only:
    # visible_employee_ids still decides every read and write.
    roots = selectable_managers(db, actor)
    result = [{"employee_id": employee.employee_id, "name": employee.employee_name,
               "department": employee.department, **metrics[employee.employee_id]}
              for employee in db.scalars(select(Employee).where(Employee.active.is_(True), Employee.employee_id.in_(roots)).order_by(Employee.employee_name))]
    return sorted(result, key=lambda row: (-row["employee_count"], row["name"]))


@router.post("/admin/users", status_code=201)
def invite(body: Invitation, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    if str(body.tenant_id) != settings.entra_tenant_id:
        raise HTTPException(422, "Invitation must belong to the configured tenant")
    if body.role != "administrator" and not body.employee_id:
        raise HTTPException(422, "An employee mapping is required")
    if body.employee_id:
        employee = db.get(Employee, body.employee_id)
        if not employee or not employee.active:
            raise HTTPException(422, "Employee mapping not found")
        if db.scalar(select(AppUser.id).where(AppUser.employee_id == body.employee_id, AppUser.active.is_(True))):
            raise HTTPException(409, "Another active account is already mapped to this employee")
    if db.scalar(select(AppUser.id).where(
        AppUser.tenant_id == str(body.tenant_id), AppUser.object_id == str(body.object_id),
    )):
        raise HTTPException(409, "Identity already has an invitation")
    from ..identity_mappings import require_matching_identity
    require_matching_identity(db, body.employee_id, str(body.object_id))
    user = AppUser(id=str(uuid4()), tenant_id=str(body.tenant_id), object_id=str(body.object_id),
                   employee_id=body.employee_id, role=body.role, active=True, invited_by=actor.id)
    db.add(user)
    audit(db, actor, "invite", user.id, {"role": body.role})
    db.commit()
    return {"id": user.id, "role": user.role}


@router.delete("/admin/users/{user_id}", status_code=204)
def revoke(user_id: str, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..accounts import update_account
    if user_id == actor.id:
        raise HTTPException(409, "Cannot revoke your own administrator account")
    user = db.get(AppUser, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    # Same path as deactivation in Configure → Access: team grants are removed too.
    update_account(db, actor, user_id, {"active": False})
    audit(db, actor, "revoke", user_id)
    db.commit()


class CalibrationLock(BaseModel):
    locked: bool


@router.put("/admin/users/{user_id}/calibration-lock")
def calibration_lock(user_id: str, body: CalibrationLock, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..accounts import account_rows, set_calibration_lock
    user = set_calibration_lock(db, actor, user_id, body.locked)
    db.commit()
    return next(row for row in account_rows(db, actor) if row["id"] == user.id)


class BulkCalibrationLock(BaseModel):
    employee_ids: list[str] = Field(min_length=1, max_length=5000)
    locked: bool


class LockAll(BaseModel):
    expected_to_lock: int = Field(ge=0)


@router.get("/admin/calibration-locks")
def calibration_lock_list(q: str = Query(default="", max_length=120), offset: int = Query(default=0, ge=0),
                          limit: int = Query(default=50, ge=1, le=200), actor: AppUser = Depends(require_admin),
                          db: Session = Depends(get_db)):
    """Lock access screen: the complete eligible population, searched and paged on the server. Read-only."""
    from ..calibration_locks import search
    return search(db, q, offset, limit)


@router.put("/admin/calibration-locks/{employee_id}")
def calibration_lock_person(employee_id: str, body: CalibrationLock, actor: AppUser = Depends(require_admin),
                            db: Session = Depends(get_db)):
    from ..calibration_locks import set_lock
    result = set_lock(db, actor, employee_id, body.locked)
    db.commit()
    return result


@router.post("/admin/calibration-locks/bulk")
def calibration_lock_many(body: BulkCalibrationLock, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..calibration_locks import set_many
    result = set_many(db, actor, body.employee_ids, body.locked)
    db.commit()
    return result


@router.post("/admin/calibration-locks/lock-all")
def calibration_lock_all(body: LockAll, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..calibration_locks import lock_all
    result = lock_all(db, actor, body.expected_to_lock)
    db.commit()
    return result


class AccountRemoval(BaseModel):
    confirmation: str = Field(max_length=20)


class AccountRemoved(BaseModel):
    id: str
    regains_default_access: bool


@router.post("/admin/users/{user_id}/remove", response_model=AccountRemoved)
def remove_account(user_id: str, body: AccountRemoval, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Permanently remove a deactivated account record (DELETE /admin/users/{id} only deactivates)."""
    from ..accounts import remove_account as remove
    result = remove(db, actor, user_id, body.confirmation)
    db.commit()
    return result


@router.put("/admin/users/{user_id}/teams")
def grant(user_id: str, body: GrantBody, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(AppUser, user_id)
    if not user or not user.active or user.role not in {"manager", "hr_partner"}:
        raise HTTPException(422, "Proxy access needs an active manager or HR partner account")
    from ..accounts import require_grantable_manager
    require_grantable_manager(db, body.manager_employee_id)
    existing = db.scalar(select(TeamGrant).where(
        TeamGrant.user_id == user_id, TeamGrant.manager_employee_id == body.manager_employee_id,
    ))
    if existing:
        existing.can_calibrate = body.can_calibrate
    else:
        db.add(TeamGrant(user_id=user_id, manager_employee_id=body.manager_employee_id,
                         can_calibrate=body.can_calibrate))
    audit(db, actor, "grant_team", user_id, body.model_dump())
    db.commit()
    return {"status": "granted"}


@router.delete("/admin/users/{user_id}/teams/{manager_id}", status_code=204)
def revoke_team(user_id: str, manager_id: str, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    grant = db.scalar(select(TeamGrant).where(TeamGrant.user_id == user_id, TeamGrant.manager_employee_id == manager_id))
    if grant:
        db.delete(grant)
        audit(db, actor, "revoke_team", user_id, {"manager_employee_id": manager_id})
        db.commit()


def session_payload(session, *, team_current=True, can_remove=False, can_prepare=False):
    return {"id": session.id, "name": session.name, "manager_employee_id": session.manager_employee_id,
            "revision": session.revision, "cycle_id": session.cycle_id, "team_current": team_current, "can_remove": can_remove, "can_prepare": can_prepare}


@router.post("/sessions", status_code=201)
def create_session(body: SessionBody, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    manager = db.get(Employee, body.manager_employee_id)
    if not manager or not manager.active or not session_root_allowed(db, actor, body.manager_employee_id):
        raise HTTPException(403, "Session team is outside your scope")
    session = CalibrationSession(id=str(uuid4()), name=body.name, manager_employee_id=body.manager_employee_id,
                                 owner_id=actor.id, active=True, revision=1)
    cycle = selected_cycle(db, body.cycle_id)
    session.cycle_id = cycle.id if cycle else None
    db.add(session)
    audit(db, actor, "create_session", session.id)
    db.commit()
    return session_payload(session, can_remove=True, can_prepare=True)


@router.get("/sessions")
def sessions(response: Response, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    # Changing/revoking a team grant must also discard previously loaded views.
    scope = actor.role + "|" + ",".join(sorted(visible_employee_ids(db, actor))) + "|" + ",".join(
        sorted(visible_employee_ids(db, actor, write=True)))
    state = db.get(AppDataState, 1)
    scope += "|" + str(state.revision if state else 0)
    response.headers["X-Access-Revision"] = sha256(scope.encode()).hexdigest()
    stmt = select(CalibrationSession).where(CalibrationSession.active.is_(True))
    if actor.role != "administrator":
        memberships = select(SessionMember.session_id).where(SessionMember.user_id == actor.id)
        stmt = stmt.where((CalibrationSession.owner_id == actor.id) | CalibrationSession.id.in_(memberships))
    active_roots = set(db.scalars(select(Employee.employee_id).where(Employee.active.is_(True))))
    manageable = set(db.scalars(select(SessionMember.session_id).where(SessionMember.user_id == actor.id, SessionMember.can_manage.is_(True))))
    return [session_payload(session, team_current=session.manager_employee_id in active_roots,
                            can_remove=actor.role == "administrator" or session.owner_id == actor.id,
                            can_prepare=actor.role == "administrator" or session.owner_id == actor.id or session.id in manageable)
            for session in db.scalars(stmt.order_by(CalibrationSession.name))]


@router.delete("/sessions/{session_id}", status_code=204)
def remove_session(session_id: str, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    session = authorized_session(db, actor, session_id, manage=True)
    if actor.role != "administrator" and session.owner_id != actor.id:
        raise HTTPException(403, "Only the session creator or an administrator can remove it")
    session.active = False
    session.revision += 1
    audit(db, actor, "session_archived", session.id)
    db.commit()


@router.put("/sessions/{session_id}/members")
def add_member(session_id: str, body: MemberBody, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    session = authorized_session(db, actor, session_id, manage=True)
    user = db.get(AppUser, body.user_id)
    if not user or not user.active:
        raise HTTPException(422, "Active participant not found")
    member = db.scalar(select(SessionMember).where(SessionMember.session_id == session_id, SessionMember.user_id == user.id))
    if member:
        member.can_manage = body.can_manage
    else:
        db.add(SessionMember(session_id=session_id, user_id=user.id, can_manage=body.can_manage))
    session.revision += 1
    audit(db, actor, "session_member", session_id, body.model_dump())
    db.commit()
    return {"status": "added", "revision": session.revision}


@router.put("/sessions/{session_id}/exclusions/{employee_id}")
def hide_employee(session_id: str, employee_id: str, body: ExclusionBody,
                  actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    session = authorized_session(db, actor, session_id, manage=True)
    allowed = descendants(db, session.manager_employee_id) & visible_employee_ids(db, actor)
    if employee_id not in allowed:
        raise HTTPException(404, "Employee not found")
    if body.scope == "team" and not body.hidden:
        raise HTTPException(422, "Restore employees individually from the hidden list")
    if body.scope == "employee" and not body.include_self:
        raise HTTPException(422, "Select the employee or their team")
    targets = {employee_id} if body.include_self else set()
    if body.scope == "team":
        targets.update(descendants(db, employee_id) & allowed)
    if not targets:
        raise HTTPException(422, "No authorised employees selected")
    choices = ensure_choices(db, session_id)
    if body.hidden:
        choice = choices.get(employee_id)
        if choice is None:
            choice = SessionExclusionChoice(session_id=session_id, employee_id=employee_id, hide_self=False, team_employee_ids=[])
            db.add(choice)
        if body.include_self:
            choice.hide_self = True
        if body.scope == "team":
            choice.team_employee_ids = sorted(set(choice.team_employee_ids) | (targets - {employee_id}))
    else:
        # Compatibility for the former individual Restore action.
        for root, choice in choices.items():
            if root == employee_id:
                choice.hide_self = False
            choice.team_employee_ids = sorted(set(choice.team_employee_ids) - {employee_id})
            if not choice.hide_self and not choice.team_employee_ids:
                db.delete(choice)
    sync_exclusions(db, session_id)
    session.revision += 1
    audit(db, actor, "session_hide" if body.hidden else "session_restore", session_id,
          {"employee_id": employee_id, "scope": body.scope, "include_self": body.include_self, "employee_ids": sorted(targets)})
    db.commit()
    return {"status": "hidden" if body.hidden else "restored", "revision": session.revision, "employee_ids": sorted(targets)}


@router.put("/sessions/{session_id}/exclusion-choices/{employee_id}")
def set_exclusion_choice(session_id: str, employee_id: str, body: ExclusionChoiceBody,
                         actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    session = authorized_session(db, actor, session_id, manage=True)
    allowed = visible_employee_ids(db, actor) & descendants(db, session.manager_employee_id)
    if employee_id not in allowed:
        raise HTTPException(404, "Employee not found")
    if body.expected_revision is not None and body.expected_revision != session.revision:
        raise HTTPException(409, "This session changed. Try again once the list refreshes.")
    choices = ensure_choices(db, session_id)
    choice = choices.get(employee_id)
    if choice is None:
        choice = SessionExclusionChoice(session_id=session_id, employee_id=employee_id, hide_self=False, team_employee_ids=[])
        db.add(choice)
    team = set(choice.team_employee_ids)
    if body.hide_team:
        team.update(descendants(db, employee_id) & allowed)
    else:
        team.difference_update(allowed)
    choice.hide_self = body.hide_self
    choice.team_employee_ids = sorted(team)
    sync_exclusions(db, session_id)
    session.revision += 1
    audit(db, actor, "session_exclusion_choice", session_id, {"employee_id": employee_id, **body.model_dump(),
          "team_employee_ids": sorted(team & allowed)})
    payload = candidates_payload(db, actor, session)
    db.commit()
    return {"revision": session.revision, "candidates": payload}


@router.delete("/sessions/{session_id}/exclusion-choices/{employee_id}")
def remove_exclusion_choice(session_id: str, employee_id: str,
                            expected_revision: int | None = None, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    session = authorized_session(db, actor, session_id, manage=True)
    allowed = visible_employee_ids(db, actor) & descendants(db, session.manager_employee_id)
    if employee_id not in allowed:
        raise HTTPException(404, "Employee not found")
    if expected_revision is not None and expected_revision != session.revision:
        raise HTTPException(409, "This session changed. Try again once the list refreshes.")
    choice = ensure_choices(db, session_id).get(employee_id)
    if choice:
        if set(choice.team_employee_ids) - allowed:
            raise HTTPException(403, "An administrator must remove this shared selection")
        db.delete(choice)
    sync_exclusions(db, session_id)
    session.revision += 1
    audit(db, actor, "session_exclusion_choice_removed", session_id, {"employee_id": employee_id})
    payload = candidates_payload(db, actor, session)
    db.commit()
    return {"revision": session.revision, "candidates": payload}


@router.get("/sessions/{session_id}/exclusions")
def exclusions(session_id: str, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    # Management view outside presentation output, so exclusions can be restored.
    authorized_session(db, actor, session_id, manage=True)
    allowed = visible_employee_ids(db, actor)
    return [employee_id for employee_id in db.scalars(select(SessionExclusion.employee_id).where(
        SessionExclusion.session_id == session_id,
    )) if employee_id in allowed]


@router.get("/sessions/{session_id}/candidates")
def session_candidates(session_id: str, actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    # Preparation only: presentation endpoints always apply the exclusions.
    session = authorized_session(db, actor, session_id, manage=True)
    return candidates_payload(db, actor, session)


def candidates_payload(db, actor, session):
    allowed = visible_employee_ids(db, actor) & descendants(db, session.manager_employee_id)
    parents = dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id)).all())
    def relative_depth(employee_id):
        depth, seen = 0, set()
        while employee_id != session.manager_employee_id and employee_id in parents and employee_id not in seen:
            seen.add(employee_id)
            employee_id = parents[employee_id]
            depth += 1
        return depth if employee_id == session.manager_employee_id else None
    hidden = set(db.scalars(select(SessionExclusion.employee_id).where(SessionExclusion.session_id == session.id)))
    choices = choices_for(db, session.id)
    covered = set().union(*(choice_ids(choice) for choice in choices.values())) if choices else set()
    team_counts = scoped_team_counts(db, allowed, hidden)
    def flags(employee_id):
        choice = choices.get(employee_id)
        legacy = employee_id in hidden - covered
        hide_self = choice.hide_self if choice else legacy
        team = set(choice.team_employee_ids) & allowed if choice else set()
        return {"selected": choice is not None or legacy, "hide_self": hide_self, "hide_team": bool(team),
                "team_hidden_count": len(team), "inherited_hidden": employee_id in hidden and not hide_self}
    return [{"employee_id": employee.employee_id, "employee_name": employee.employee_name,
             "position_title": employee.position_title, "department": employee.department, "relative_depth": relative_depth(employee.employee_id),
             **team_counts[employee.employee_id], **flags(employee.employee_id),
             "hidden": employee.employee_id in hidden}
            for employee in db.scalars(select(Employee).where(Employee.employee_id.in_(allowed)).order_by(Employee.employee_name))]
