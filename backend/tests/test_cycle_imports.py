"""Exercise the real staged importer and authorization through HTTP."""
from sqlalchemy import select
from app import prototype
from import_fixtures import imported_fixture
from app.models import AppUser, AppDataState, EmployeeAssessment, StagedImport, WorkforceSnapshot, CalibrationEvent
from test_prototype import pilot, login
from app.imports import build_import_plan
from app.models import Employee
from app.access import descendants


def test_committed_extract_fields_match_database_and_employee_responses(pilot):
    client, factory = pilot; login(client)
    blocked = preview(client, variant="generated")
    ready = preview(client, variant="generated", excluded_pdp_ids=blocked["unmatched_pdp_ids"],
                    exclusion_reason="No matching employee in the 2026 Workforce extract")
    commit(client, ready)
    plan = build_import_plan(*imported_fixture(), cycle="2026")
    rows = client.get("/api/employees").json()
    assert len(rows) == 10
    with factory() as db:
        snapshots = {r.employee_id: r for r in db.scalars(select(WorkforceSnapshot))}
        assessments = {r.employee_id: r for r in db.scalars(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == ready["cycle_id"]))}
        assert len(snapshots) == len(assessments) == 10
        for row in rows:
            employee_id = row["employee_id"]
            source = plan.workforce[employee_id]
            assert row["employee_name"] == " ".join(filter(None, [source["first_name"], source["last_name"]]))
            assert row["reports_to"] == (source["manager_name"] or "No manager")
            snapshot = snapshots[employee_id].data
            for key in ("function", "team", "location", "employment_category", "position_id", "manager_position_id", "gender"):
                assert row[key] == snapshot[key] == source[key]
            for key in ("cost_centre", "cost_centre_code", "email"):
                assert row["workforce_details"][key] == snapshot[key] == source[key]
            # Restricted fields remain stored at import but are not returned to the browser.
            for key in ("birth_date", "currency", "pay_grade", "login_email", "gross_amount",
                        "full_time_gross_amount", "full_time_fixed_salary", "hourly_pay"):
                assert key not in row["workforce_details"]
            for key in ("fte", "reportable_fte"):
                assert row[key] == snapshot[key] == (str(source[key]) if source[key] is not None else None)
            for key in ("start_date", "contract_end_date"):
                assert row[key] == (source[key]["value"] if source[key] else None)
            assert row["rating_overall_current"] == assessments[employee_id].source["overall"]["value"]
            assert row["source_rating_status"] == assessments[employee_id].source["overall"]["status"]
            assert len(row["goals"]) == len(assessments[employee_id].source["goals"])
            for shown, goal in zip(row["goals"], assessments[employee_id].source["goals"]):
                assert shown["section"] == goal["section"] and shown["objective_name"] == goal["name"]
                assert shown["rating_status"] == goal["official_rating"]["status"]
                assert shown["self_rating_status"] == goal["self_rating"]["status"]
                assert all("comment_owner_id" not in c for c in shown["contributions"])
        # Withholding a manager must also withhold their source position identifier.
        scoped_ids = descendants(db, "QA-FIN")
        manager_ids = select(Employee.manager_employee_id).where(Employee.active.is_(True))
        parent = db.scalar(select(Employee).where(Employee.employee_id.in_(scoped_ids), Employee.employee_id.in_(manager_ids)))
        assert parent
        child = db.scalar(select(Employee).where(Employee.active.is_(True), Employee.manager_employee_id == parent.employee_id))
        assert child and snapshots[child.employee_id].data["manager_position_id"]
        child_id = child.employee_id
        parent_id = parent.employee_id
    response = client.post("/api/sessions", json={"name": "Sensitive manager", "manager_employee_id": "QA-FIN", "cycle_id": ready["cycle_id"]})
    assert response.status_code == 201
    session = response.json()
    assert client.put(f"/api/sessions/{session['id']}/exclusions/{parent_id}", json={"hidden": True}).status_code == 200
    child = client.get(f"/api/employees/{child_id}", params={"session_id": session["id"]}).json()
    # Hiding a manager's assessment keeps the reporting relationship (Reports to and position ID).
    assert child["manager_employee_id"] == parent_id and child["reports_to"] != "Manager withheld for session"
    assert child["manager_position_id"] is not None
    assert client.get(f"/api/employees/{parent_id}", params={"session_id": session["id"]}).status_code == 404
    assert client.get(f"/api/employees/{child_id}").json()["manager_position_id"] is not None


RESTRICTED_KEYS = {"birth_date", "gross_amount", "full_time_gross_amount", "full_time_fixed_salary",
                   "hourly_pay", "currency", "pay_grade", "login_email"}


def test_restricted_workforce_fields_never_reach_the_browser(pilot):
    # SSO guide: remove restricted fields (DOB, pay) before returning data; the raw bytes are checked,
    # so a key cannot slip back in under profile_fields or any other nesting.
    client, factory = pilot; login(client)
    blocked = preview(client, variant="generated")
    ready = preview(client, variant="generated", excluded_pdp_ids=blocked["unmatched_pdp_ids"],
                    exclusion_reason="No matching employee in the 2026 Workforce extract")
    commit(client, ready)
    listing = client.get("/api/employees")
    assert listing.status_code == 200 and listing.json()
    detail = client.get(f"/api/employees/{listing.json()[0]['employee_id']}")
    assert detail.status_code == 200
    for response in (listing, detail):
        for key in RESTRICTED_KEYS:
            assert f'"{key}"' not in response.text
    assert set(detail.json()["workforce_details"]) == {"cost_centre", "cost_centre_code", "email"}


def test_generated_population_has_multilevel_scopes_and_admin_only_configuration(pilot):
    client, _ = pilot; login(client)
    rejected = preview(client, variant="generated")
    batch = preview(client, variant="generated", excluded_pdp_ids=rejected["unmatched_pdp_ids"],
                    exclusion_reason="Test reconciliation: PDP IDs have no Workforce match")
    commit(client, batch)
    summary = client.get("/api/imports/organisation").json()
    assert summary["employee_count"] == 10
    assert summary["matched_pdp_count"] == 9
    assert summary["reporting_levels"] == 3
    for profile, root, count, levels in [("demo-finance-manager", "QA-FIN", 4, 2), ("demo-member-manager", "QA-MEM", 2, 1)]:
        login(client)
        assert client.put("/api/prototype/persona-mapping", json={"profile_id": profile, "employee_id": root}).status_code == 200
        account = next(p for p in client.get("/api/prototype/profiles").json() if p["id"] == profile)
        assert account["employee_count"] == count and account["reporting_levels"] == levels
        login(client, profile)
        assert client.get("/api/imports/organisation").status_code == 403
        rows = client.get("/api/employees").json()
        assert len(rows) == count and root not in {row["employee_id"] for row in rows}
        assert len({row["reports_to"] for row in rows}) >= 1
        team = client.get("/api/teams").json()[0]
        assert team["employee_count"] == count and team["reporting_levels"] == levels
    login(client)
    assert len(client.get("/api/employees").json()) == 10
    assert sum(b["status"] == "committed" for b in client.get("/api/imports").json()) == 1


def test_import_marks_old_session_teams_unavailable_without_broadening_access(pilot):
    client, _ = pilot; login(client)
    assert client.get("/api/sessions").json()[0]["team_current"] is True
    rejected = preview(client, variant="generated")
    batch = preview(client, variant="generated", excluded_pdp_ids=rejected["unmatched_pdp_ids"],
                    exclusion_reason="No matching employee in the 2026 Workforce extract")
    commit(client, batch)
    old = next(s for s in client.get("/api/sessions").json() if s["id"] == "demo-finance-session")
    assert old["team_current"] is False
    assert client.get("/api/employees", params={"session_id": old["id"]}).json() == []
    assert len(client.get("/api/employees").json()) == 10
    assert client.post("/api/sessions", json={"name": "Inactive team", "manager_employee_id": "DEMO-FIN"}).status_code == 403
    current = client.post("/api/sessions", json={"name": "Current team", "manager_employee_id": "QA-FIN"})
    assert current.status_code == 201 and current.json()["team_current"] is True
    assert len(client.get("/api/employees", params={"session_id": current.json()["id"]}).json()) == 4
    login(client, "demo-hr-partner")
    assert client.get("/api/employees").json() == []
    assert all(s["id"] != current.json()["id"] for s in client.get("/api/sessions").json())


def preview(client, cycle="2026", variant="base", **extra):
    wf, pdp = imported_fixture() if variant == "generated" else prototype.fixture(variant)
    response = client.post("/api/imports/preview", json={"workforce_csv": wf.decode(), "pdp_csv": pdp.decode(), "cycle": cycle, **extra})
    assert response.status_code == 200, response.text
    return response.json()


def commit(client, batch, activate=True, status=200):
    response = client.post(f"/api/imports/{batch['id']}/commit", json={"activate": activate})
    assert response.status_code == status, response.text
    return response.json()


def employee(client, cycle, employee_id="DEMO-A1"):
    response = client.get(f"/api/employees/{employee_id}", params={"cycle_id": cycle})
    assert response.status_code == 200, response.text
    return response.json()


def test_several_years_keep_calibration_and_comparison_separate(pilot):
    client, factory = pilot; login(client)
    current = preview(client); commit(client, current)
    assert employee(client, current["cycle_id"])["rating_overall_last_year"] is None
    response = client.patch("/api/employees/DEMO-A1/calibration", params={"cycle_id": current["cycle_id"]},
                            json={"calibrated_rating": 4, "rationale": "2026 moderation"})
    assert response.status_code == 200
    prior = preview(client, "2025", "refresh"); commit(client, prior, activate=False)
    older = preview(client, "2024"); commit(client, older, activate=False)
    assert employee(client, current["cycle_id"])["rating_overall_calibrated"] == 4
    assert employee(client, prior["cycle_id"])["rating_overall_calibrated"] == 5
    assert employee(client, older["cycle_id"])["rating_overall_calibrated"] == 3
    assert client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"previous_cycle_id": prior["cycle_id"]}).status_code == 200
    row = employee(client, current["cycle_id"])
    assert row["rating_overall_last_year"] == 5 and row["previous_cycle"] == "2025"
    assert client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"previous_cycle_id": older["cycle_id"]}).status_code == 200
    assert employee(client, current["cycle_id"])["rating_overall_last_year"] == 3
    with factory() as db:
        assert db.get(AppDataState, 1).active_cycle_id == current["cycle_id"]
        event = db.scalar(select(CalibrationEvent).where(CalibrationEvent.employee_id == "DEMO-A1"))
        assert event.cycle_id == current["cycle_id"]


def test_refresh_preserves_decisions_even_when_made_after_preview(pilot):
    client, factory = pilot; login(client)
    first = preview(client); commit(client, first)
    refresh = preview(client, variant="refresh")
    assert client.patch("/api/employees/DEMO-A1/calibration", json={"calibrated_rating": 4, "rationale": "Retain this decision"}).status_code == 200
    result = commit(client, refresh)
    assert "DEMO-A1" in result["review_required"]
    row = employee(client, first["cycle_id"])
    assert row["rating_overall_current"] == 5 and row["rating_overall_calibrated"] == 4
    assert row["rationale"] == "Retain this decision" and row["review_required"]
    assert client.post("/api/employees/DEMO-A1/revert", params={"cycle_id": first["cycle_id"]}).json()["rating_overall_calibrated"] == 5
    assert not employee(client, first["cycle_id"])["review_required"]


def test_duplicate_batch_and_stale_preview_are_explicit(pilot):
    client, _ = pilot; login(client)
    first = preview(client); second = preview(client)
    assert second["duplicate"] and second["id"] == first["id"]
    other = preview(client, "2025")
    commit(client, first)
    assert commit(client, first)["duplicate"]
    assert "preview" in commit(client, other, activate=False, status=409)["detail"]
    repreview = preview(client, "2025")
    assert repreview["id"] == other["id"] and repreview["population"]["new"] == 0
    commit(client, repreview, activate=False)


def test_cycle_locks_and_session_cycle_binding_cannot_be_bypassed(pilot):
    client, _ = pilot; login(client)
    first = preview(client); commit(client, first)
    prior = preview(client, "2025"); commit(client, prior, activate=False)
    session = client.post("/api/sessions", json={"name": "2026 team", "manager_employee_id": "DEMO-FIN", "cycle_id": first["cycle_id"]}).json()
    assert client.get("/api/employees", params={"session_id": session["id"], "cycle_id": prior["cycle_id"]}).status_code == 409
    pending = preview(client, variant="refresh")
    assert client.patch(f"/api/review-cycles/{first['cycle_id']}", json={"locked": True}).status_code == 200
    assert not employee(client, first["cycle_id"])["can_calibrate"]
    assert client.patch("/api/employees/DEMO-A1/calibration", json={"calibrated_rating": 5}).status_code == 409
    assert client.post("/api/employees/DEMO-A1/revert").status_code == 409
    commit(client, pending, status=409)
    assert client.patch("/api/employees/DEMO-A1/calibration", params={"cycle_id": prior["cycle_id"]}, json={"calibrated_rating": 2}).status_code == 200


def test_generated_import_requires_reconciliation_and_survives_restart(pilot):
    client, factory = pilot; login(client)
    rejected = preview(client, variant="generated")
    assert rejected["status"] == "rejected" and len(rejected["unmatched_pdp_ids"]) == 2
    commit(client, rejected, status=409)
    wf, pdp = imported_fixture()
    bad = {"workforce_csv": wf.decode(), "pdp_csv": pdp.decode(), "cycle": "2026",
           "excluded_pdp_ids": rejected["unmatched_pdp_ids"]}
    assert client.post("/api/imports/preview", json=bad).status_code == 422
    approved = preview(client, variant="generated", excluded_pdp_ids=rejected["unmatched_pdp_ids"], exclusion_reason="Test reconciliation approved")
    assert approved["status"] == "validated"
    old_revision = client.get("/api/sessions").headers["X-Access-Revision"]
    commit(client, approved)
    rows = client.get("/api/employees").json()
    assert len(rows) == 10 and not any(r["employee_id"].startswith("DEMO-") for r in rows)
    assert sum(r["source_rating_status"] == "missing" for r in rows) == 1
    assert all(r["rating_overall_last_year"] is None and r["gender"] in {"Female", "Male"} for r in rows)
    assert sum(r["age"] is None for r in rows) == 1
    assert any(len(g["contributions"]) > 1 for r in rows for g in r["goals"])
    assert all(r["overall_summary_comments"] is None and r["self_overall"] is None for r in rows)
    assert client.get("/api/sessions").headers["X-Access-Revision"] != old_revision
    with factory() as db:
        assert db.get(StagedImport, approved["id"]).data is None
        snapshot = db.scalar(select(WorkforceSnapshot))
        assert {"gross_amount", "birth_date", "email", "login_email", "gender"} <= set(snapshot.data)
        assert len(list(db.scalars(select(AppUser)))) == 4  # Extract fields never invite users.
        prototype.seed_prototype(db)  # Restart must accept the explicitly committed test population.


def test_imported_hierarchy_personas_and_session_exclusions_remain_server_enforced(pilot):
    client, _ = pilot; login(client)
    pending = preview(client, variant="generated")
    ready = preview(client, variant="generated", excluded_pdp_ids=pending["unmatched_pdp_ids"], exclusion_reason="Test only")
    commit(client, ready)
    root = client.get("/api/teams").json()[0]["employee_id"]
    assert client.put("/api/prototype/persona-mapping", json={"profile_id": "demo-finance-manager", "employee_id": root}).status_code == 200
    login(client, "demo-finance-manager")
    rows = client.get("/api/employees").json()
    assert rows and root not in {r["employee_id"] for r in rows}
    assert client.get(f"/api/employees/{root}").status_code == 404
    assert client.post("/api/imports/preview", json={}).status_code == 403
    session = client.post("/api/sessions", json={"name": "Imported team", "manager_employee_id": root}).json()
    hidden = rows[0]["employee_id"]
    assert client.put(f"/api/sessions/{session['id']}/exclusions/{hidden}", json={"hidden": True}).status_code == 200
    params = {"session_id": session["id"], "cycle_id": ready["cycle_id"]}
    assert hidden not in {r["employee_id"] for r in client.get("/api/employees", params=params).json()}
    assert client.get(f"/api/employees/{hidden}", params=params).status_code == 404


def test_non_sample_upload_still_validates_unmatched_pdp_records(pilot):
    client, factory = pilot; login(client)
    wf, pdp = prototype.fixture()
    response = client.post("/api/imports/preview", json={"workforce_csv": wf.decode().replace("DEMO-A1", "REAL-EMPLOYEE"), "pdp_csv": pdp.decode(), "cycle": "2026"})
    assert response.status_code == 200
    assert response.json()["status"] == "rejected"
    assert any(issue["code"] == "pdp_employee_not_in_workforce" for issue in response.json()["validation"]["issues"])
    with factory() as db:
        staged = db.get(StagedImport, response.json()["id"])
        assert staged.data is None
