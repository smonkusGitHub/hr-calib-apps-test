"""Configure -> Lock access: list, search and set calibration locks across the eligible population.

Reuses the PR #33 lock (app_users.calibration_locked, set_calibration_lock, its audit records and the
access-revision refresh). Nothing here grants access or changes roles:

* The eligible population is every active employee with a current direct report, plus every existing
  manager or HR partner account. Listing or searching never creates accounts or applies locks.
* Locking someone with an existing account calls set_calibration_lock (administrators stay unlockable).
* Locking a mapped person who has never signed in creates the same default manager account automatic
  provisioning would create, already locked. It keeps the default-access mark, so it is still re-checked
  on every request (switch, mapping and current employment), and their first sign-in uses it.
* Nobody is locked by default: new accounts and automatic provisioning start unlocked.
"""
from dataclasses import dataclass
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .accounts import DEFAULT_ACCESS_MARK, LOCKABLE_ROLES, set_calibration_lock
from .config import settings
from .models import AccessAudit, AppUser, Employee, EmployeeIdentity

NO_MAPPING = ("No Entra identity mapping. Import one in Configure → Access → Identity mappings, "
              "then lock this manager.")
ADMINISTRATOR = "Administrators can't be locked."
NOT_CURRENT = "Not a current employee, and no account to lock."
MAX_BULK = 5000


@dataclass
class Entry:
    employee_id: str
    name: str | None
    department: str | None
    account: AppUser | None
    mapping: EmployeeIdentity | None
    current: bool

    @property
    def reason(self) -> str | None:
        if self.account is not None:
            return ADMINISTRATOR if self.account.role not in LOCKABLE_ROLES else None
        if not self.current:
            return NOT_CURRENT
        return None if self.mapping is not None else NO_MAPPING

    @property
    def manager_role(self) -> bool:
        """Holds (or, before first sign-in, would be given) the Manager role. HR partners and administrators don't."""
        return self.account is None or self.account.role == "manager"

    @property
    def locked(self) -> bool:
        return bool(self.account and self.account.calibration_locked)

    def row(self) -> dict:
        account = self.account
        return {
            "employee_id": self.employee_id, "employee_name": self.name, "department": self.department,
            "account_id": account.id if account else None,
            "account_role": account.role if account else None,
            "account_active": account.active if account else None,
            "signed_in_before": bool(account),
            "mapped": self.mapping is not None,
            "calibration_locked": self.locked,
            "lockable": self.reason is None,
            "reason": self.reason,
        }


def _pick_account(candidates: list[AppUser], mapping: EmployeeIdentity | None) -> AppUser | None:
    """The account that represents this person: active first, then the one their Entra identity signs in to."""
    if not candidates:
        return None
    object_id = mapping.object_id if mapping else None
    return sorted(candidates, key=lambda a: (not a.active, a.object_id != object_id, a.id))[0]


def population(db: Session) -> list[Entry]:
    """Every eligible person, sorted by name then employee ID. Read-only."""
    tenant = settings.entra_tenant_id
    managers = set(db.scalars(select(Employee.manager_employee_id).where(
        Employee.active.is_(True), Employee.manager_employee_id.is_not(None))))
    accounts = list(db.scalars(select(AppUser)))
    mappings = {m.employee_id: m for m in db.scalars(select(EmployeeIdentity).where(EmployeeIdentity.tenant_id == tenant))}
    by_object = {a.object_id: a for a in accounts if a.tenant_id == tenant}
    linked: dict[str, list[AppUser]] = {}
    for account in accounts:
        if account.employee_id:
            linked.setdefault(account.employee_id, []).append(account)
    account_people = {a.employee_id for a in accounts if a.employee_id and a.role in LOCKABLE_ROLES}
    wanted = managers | account_people
    people = {e.employee_id: e for e in db.scalars(select(Employee).where(Employee.employee_id.in_(wanted)))} if wanted else {}
    entries = []
    for employee_id in wanted:
        employee = people.get(employee_id)
        current = bool(employee and employee.active)
        if employee_id in managers and not current:
            continue
        mapping = mappings.get(employee_id)
        candidates = list(linked.get(employee_id, []))
        if mapping and (signed := by_object.get(mapping.object_id)) is not None and signed not in candidates:
            candidates.append(signed)
        entries.append(Entry(employee_id, employee.employee_name if employee else None,
                             employee.department if employee else None, _pick_account(candidates, mapping), mapping, current))
    return sorted(entries, key=lambda e: ((e.name or "").casefold(), e.employee_id))


def search(db: Session, q: str = "", offset: int = 0, limit: int = 50) -> dict:
    entries = population(db)
    needle = q.strip().casefold()
    matches = [e for e in entries if not needle or needle in (e.name or "").casefold() or needle in e.employee_id.casefold()]
    return {
        "total": len(matches), "offset": offset, "limit": limit,
        "rows": [e.row() for e in matches[offset:offset + limit]],
        "summary": summary(entries),
    }


def summary(entries: list[Entry]) -> dict:
    lockable = [e for e in entries if e.reason is None]
    managers = [e for e in lockable if e.manager_role]
    return {"eligible": len(entries), "lockable": len(lockable), "locked": sum(e.locked for e in entries),
            "managers_to_lock": sum(not e.locked for e in managers), "managers_locked": sum(e.locked for e in managers),
            "not_managers": len(lockable) - len(managers), "ineligible": len(entries) - len(lockable)}


def _prepare_locked_account(db: Session, actor: AppUser, entry: Entry) -> AppUser:
    """Create the normal default manager account for a mapped person who has not signed in, already locked."""
    mapping = entry.mapping
    user = AppUser(id=str(uuid4()), tenant_id=mapping.tenant_id, object_id=mapping.object_id,
                   employee_id=entry.employee_id, role="manager", active=True,
                   invited_by=DEFAULT_ACCESS_MARK, calibration_locked=True)
    try:
        with db.begin_nested():
            db.add(user)
            db.flush()
    except IntegrityError:
        # The person signed in meanwhile (or their identity already has an account): lock that one instead.
        existing = db.scalar(select(AppUser).where(AppUser.tenant_id == mapping.tenant_id, AppUser.object_id == mapping.object_id))
        if existing is None:
            raise HTTPException(409, "This person's account changed. Refresh and try again.")
        return set_calibration_lock(db, actor, existing.id, True)
    db.add(AccessAudit(actor_id=actor.id, action="calibration_lock", target_id=user.id,
                       detail={"role": "manager", "employee_id": entry.employee_id, "before_first_sign_in": True}))
    return user


def _apply(db: Session, actor: AppUser, entry: Entry, locked: bool) -> str:
    """Set one person's lock. Returns 'locked', 'unlocked' or 'unchanged'; raises for ineligible people."""
    if entry.reason is not None:
        raise HTTPException(409, entry.reason)
    if entry.locked == locked:
        return "unchanged"
    if entry.account is not None:
        set_calibration_lock(db, actor, entry.account.id, locked)
    elif locked:
        entry.account = _prepare_locked_account(db, actor, entry)
    else:
        return "unchanged"   # no account and not locked: nothing to remove
    return "locked" if locked else "unlocked"


def set_lock(db: Session, actor: AppUser, employee_id: str, locked: bool) -> dict:
    entry = next((e for e in population(db) if e.employee_id == employee_id), None)
    if entry is None:
        raise HTTPException(404, "Not in the eligible manager population")
    status = _apply(db, actor, entry, locked)
    return {"status": status, "row": entry.row()}


def set_many(db: Session, actor: AppUser, employee_ids: list[str], locked: bool) -> dict:
    """Lock or unlock several people. Each is applied independently and reported with its actual outcome."""
    entries = {e.employee_id: e for e in population(db)}
    results = []
    for employee_id in dict.fromkeys(employee_ids):
        entry = entries.get(employee_id)
        if entry is None:
            results.append({"employee_id": employee_id, "status": "failed", "reason": "Not in the eligible manager population"})
            continue
        try:
            with db.begin_nested():
                status = _apply(db, actor, entry, locked)
            results.append({"employee_id": employee_id, "status": status, "reason": None})
        except HTTPException as exc:
            results.append({"employee_id": employee_id, "status": "failed", "reason": exc.detail})
    counts = {key: sum(r["status"] == key for r in results) for key in ("locked", "unlocked", "unchanged", "failed")}
    return {"counts": counts, "results": results}


def lock_all(db: Session, actor: AppUser, expected_to_lock: int) -> dict:
    """Lock every eligible Manager-role person in the current population.

    HR partners and administrators are left unchanged (HR partners can still be locked individually or by an
    explicit selection). A one-off action, not a default for future managers. expected_to_lock is the count the
    administrator confirmed; if it no longer matches, nothing is locked and the screen shows the fresh count.
    """
    entries = population(db)
    current = summary(entries)
    if current["managers_to_lock"] != expected_to_lock:
        raise HTTPException(409, f"The manager list changed: {current['managers_to_lock']} would now be locked. Review and confirm again.")
    targets = [e.employee_id for e in entries if e.reason is None and e.manager_role and not e.locked]
    result = set_many(db, actor, targets, True)
    result["skipped_ineligible"] = current["ineligible"]
    result["skipped_not_managers"] = current["not_managers"]
    return result
