from uuid import uuid4

import pytest

from app.activity import account_label, clean_detail
from app.config import settings
from app.imports import RESTRICTED_WORKFORCE_KEYS
from app.models import AccessAudit, AppUser, Employee
from test_access import TENANT, new_session, workspace
from test_revised_imports import files


def all_keys(value):
    if isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from all_keys(item)
    elif isinstance(value, list):
        for item in value:
            yield from all_keys(item)


@pytest.fixture
def busy_workspace(workspace, monkeypatch):
    """A manager calibrates, an administrator invites an account, then Workforce and PDP data are loaded."""
    from app.import_runs import commit_run, stage_run
    client, db, users, current, app = workspace
    session_id = new_session(client)
    # Pick a rating that differs from A's seeded calibrated rating, so this is a real rating change.
    start = db.get(Employee, "A").rating_overall_calibrated
    changed = client.patch("/api/employees/A/calibration", params={"session_id": session_id},
                           json={"calibrated_rating": 2 if start != 2 else 4, "rationale": "Evidence supports a different rating"})
    assert changed.status_code == 200, changed.text
    current["user"] = users["admin"]
    invited = client.post("/api/admin/users", json={"tenant_id": TENANT, "object_id": str(uuid4()), "employee_id": "C", "role": "manager"})
    assert invited.status_code == 201, invited.text
    # A restricted workforce field must never reach the browser, even if one was written into an audit detail.
    db.add(AccessAudit(actor_id=users["admin"].id, action="grant_team", target_id=invited.json()["id"],
                       detail={"manager_employee_id": "M", "can_calibrate": True, "gross_amount": 1, "Pay Grade": "X",
                               "nested": {"birth_date": "1990-01-01", "kept": 1}, "rows": [{"login_email": "x@example.invalid"}]}))
    db.commit()
    wf, years = files()
    with monkeypatch.context() as patch:
        patch.setattr(settings, "deployment_profile", "company_azure")
        patch.setattr(settings, "prototype_mode", False)
        staged = stage_run(db, users["admin"], wf, years, current_year="2026", comparison_year="2025")
        assert commit_run(db, users["admin"], staged["id"], acknowledge_warnings=True)["status"] == "committed"
    return client, db, users, current, session_id, invited.json()["id"]


def test_administrator_sees_upload_calibration_and_invite_newest_first(busy_workspace):
    client, db, users, current, session_id, invited_id = busy_workspace
    current["user"] = users["admin"]
    response = client.get("/api/admin/activity")
    assert response.status_code == 200, response.text
    entries = response.json()
    by_action = {}
    for entry in entries:
        by_action.setdefault(entry["action"], []).append(entry)
    assert {"import_run_commit", "calibration_changed", "invite", "create_session"} <= set(by_action)
    stamps = [entry["created_at"] for entry in entries]
    assert stamps == sorted(stamps, reverse=True)
    # Metadata and intermediate steps are folded into the entries above, not listed separately.
    assert not {"calibration_history", "import_run_preview", "import_staged", "import_committed"} & set(by_action)

    admin_label = f"Administrator ({users['admin'].id[:8]})"
    upload = by_action["import_run_commit"][0]
    assert upload["actor"] == admin_label and upload["actor_id"] == users["admin"].id
    assert upload["target_label"] == "Workforce and PDP data"
    assert upload["detail"]["review_year"] == "2025, 2026" and upload["detail"]["status"] == "Committed"

    rating = by_action["calibration_changed"][0]
    assert rating["actor"] == db.get(Employee, "M").employee_name
    assert rating["target_label"] == db.get(Employee, "A").employee_name
    assert rating["detail"]["new_rating"] in (2, 4) and rating["detail"]["new_rating"] != rating["detail"]["previous_rating"]
    assert rating["detail"]["rationale"] == "Evidence supports a different rating"
    assert rating["detail"]["role_at_time"] == "manager"

    invite = by_action["invite"][0]
    assert invite["actor"] == admin_label
    assert invite["target_label"] == db.get(Employee, "C").employee_name
    assert invite["detail"] == {"role": "manager"}
    assert by_action["create_session"][0]["target_label"] == "Leadership calibration"
    assert by_action["create_session"][0]["actor"] == db.get(Employee, "M").employee_name


def test_managers_and_hr_partners_cannot_read_activity(busy_workspace):
    client, db, users, current, session_id, invited_id = busy_workspace
    for key in ("manager", "hr", "other"):
        current["user"] = users[key]
        for query in ("", "?limit=1", "?offset=1"):
            assert client.get(f"/api/admin/activity{query}").status_code == 403


def test_activity_detail_never_holds_restricted_workforce_fields(busy_workspace):
    client, db, users, current, session_id, invited_id = busy_workspace
    current["user"] = users["admin"]
    entries = client.get("/api/admin/activity").json()
    planted = [e for e in entries if e["action"] == "grant_team"]
    assert len(planted) == 1
    assert planted[0]["detail"]["nested"]["kept"] == 1
    assert planted[0]["detail"]["can_calibrate"] is True
    assert planted[0]["detail"]["manager"] == db.get(Employee, "M").employee_name
    restricted = {key.lower() for key in RESTRICTED_WORKFORCE_KEYS}
    for entry in entries:
        leaked = {key for key in all_keys(entry["detail"]) if key.strip().lower().replace(" ", "_") in restricted}
        assert not leaked, (entry["action"], leaked)


def test_limit_and_offset_page_through_the_same_ordering(busy_workspace):
    client, db, users, current, session_id, invited_id = busy_workspace
    current["user"] = users["admin"]
    full = client.get("/api/admin/activity?limit=500").json()
    assert len(full) >= 5
    assert client.get("/api/admin/activity?limit=1").json() == full[:1]
    assert client.get("/api/admin/activity?limit=2&offset=1").json() == full[1:3]
    assert client.get(f"/api/admin/activity?limit=3&offset={len(full) - 1}").json() == full[-1:]
    for bad in ("limit=0", "limit=501", "offset=-1", "limit=abc"):
        assert client.get(f"/api/admin/activity?{bad}").status_code == 422


def test_actor_falls_back_to_role_and_short_id_without_leaking_unknown_accounts():
    named = AppUser(id="11111111-aaaa", tenant_id="t", object_id="o", employee_id="E1", role="manager", active=True)
    bare = AppUser(id="22222222-bbbb", tenant_id="t", object_id="o", employee_id=None, role="hr_partner", active=True)
    users = {named.id: named, bare.id: bare}
    people = {"E1": "Morgan Example"}
    assert account_label(named.id, users, people) == "Morgan Example"
    assert account_label(bare.id, users, people) == "HR partner (22222222)"
    assert account_label("33333333-cccc", users, people) == "Unknown account (33333333)"
    assert account_label(None, users, people) == "Not recorded"
    # An account whose employee record is missing still gets the role fallback.
    assert account_label(named.id, users, {}) == "Manager (11111111)"


def test_clean_detail_removes_restricted_and_internal_keys_at_any_depth():
    detail = {"role": "manager", "event_id": 4, "Birth Date": "x", "nested": [{"currency": "AUD", "keep": 1}]}
    assert clean_detail(detail) == {"role": "manager", "nested": [{"keep": 1}]}
