"""Resolve the signed-in Entra identity to an application account.

Explicit accounts (administrator invitations) always win and are used exactly as configured: a
deactivated account stays revoked. When DEFAULT_MANAGER_ACCESS is on and there is no account at all,
an active Workforce employee whose Entra identity an administrator imported (employee_identities)
is given a default manager account: their reporting descendants, never their own record.

Default accounts are re-checked on every request, so they lose access as soon as the switch is turned
off, the identity mapping is removed or changed, or the employee stops being current.
Microsoft Entra enterprise-application sign-in controls still apply before any token reaches here.
"""
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .accounts import DEFAULT_ACCESS_MARK
from .config import settings
from .models import AccessAudit, AppUser, Employee, EmployeeIdentity


def _mapped_current_employee(db: Session, tenant_id: str, object_id: str) -> str | None:
    mapping = db.scalar(select(EmployeeIdentity).where(
        EmployeeIdentity.tenant_id == tenant_id, EmployeeIdentity.object_id == object_id))
    if not mapping:
        return None
    employee = db.get(Employee, mapping.employee_id)
    return employee.employee_id if employee and employee.active else None


def would_receive_default_access(db: Session, tenant_id: str, object_id: str, *, ignoring_user_id: str | None = None) -> bool:
    """True when this identity, with no account record, would get a default manager account at its next
    sign-in. Used to warn administrators before an account record is removed; it never grants access."""
    if not settings.default_manager_access:
        return False
    employee_id = _mapped_current_employee(db, tenant_id, object_id)
    if employee_id is None:
        return False
    other = select(AppUser.id).where(AppUser.employee_id == employee_id, AppUser.active.is_(True))
    if ignoring_user_id:
        other = other.where(AppUser.id != ignoring_user_id)
    return db.scalar(other) is None


def default_account_still_valid(db: Session, user: AppUser) -> bool:
    return bool(settings.default_manager_access and user.role == "manager"
                and user.employee_id
                and _mapped_current_employee(db, user.tenant_id, user.object_id) == user.employee_id)


def resolve_account(db: Session, tenant_id: str, object_id: str) -> AppUser | None:
    user = db.scalar(select(AppUser).where(AppUser.tenant_id == tenant_id, AppUser.object_id == object_id))
    if user is not None:
        if not user.active:
            return None  # revoked: never reactivated automatically
        if user.invited_by == DEFAULT_ACCESS_MARK and not default_account_still_valid(db, user):
            return None
        return user
    if not settings.default_manager_access:
        return None
    employee_id = _mapped_current_employee(db, tenant_id, object_id)
    if employee_id is None:
        return None  # unmapped or no longer current: no employee-data access
    if db.scalar(select(AppUser.id).where(AppUser.employee_id == employee_id, AppUser.active.is_(True))):
        return None  # another explicit account already represents this employee
    user = AppUser(id=str(uuid4()), tenant_id=tenant_id, object_id=object_id, employee_id=employee_id,
                   role="manager", active=True, invited_by=DEFAULT_ACCESS_MARK)
    try:
        with db.begin_nested():
            db.add(user)
            db.add(AccessAudit(actor_id=user.id, action="default_access", target_id=user.id, detail={"role": "manager"}))
        db.commit()
    except IntegrityError:
        db.rollback()  # a concurrent first sign-in created it; use that account
        user = db.scalar(select(AppUser).where(AppUser.tenant_id == tenant_id, AppUser.object_id == object_id))
        return user if user is not None and user.active else None
    return user
