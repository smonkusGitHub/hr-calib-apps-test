from sqlalchemy import delete, select
from app.models import AppDataState, CycleWorkforceSnapshot, EmployeeAssessment
from test_prototype import pilot, login
from test_cycle_imports import preview, commit
import json
from app.extract_view import value_token


def test_view_data_requires_administrator_for_catalog_and_records(pilot):
    client, _ = pilot
    assert client.get("/api/imports/data").status_code == 401
    for profile in ["demo-finance-manager", "demo-member-manager", "demo-hr-partner"]:
        login(client, profile)
        assert client.get("/api/imports/data").status_code == 403
        assert client.get("/api/imports/data/unknown/workforce").status_code == 403


def test_view_data_keeps_years_source_values_and_comparison_roles_separate(pilot):
    client, factory = pilot; login(client)
    current = preview(client, workforce_filename="../Workforce-2026.csv", pdp_filename="PDP-2026.csv"); commit(client, current)
    prior = preview(client, "2025", "refresh"); commit(client, prior, activate=False)
    client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"previous_cycle_id": prior["cycle_id"]})
    catalog = client.get("/api/imports/data").json()
    assert {c["name"]: c["role"] for c in catalog["cycles"]} == {"2026": "current", "2025": "comparison"}
    assert catalog["comparison_cycle_id"] == prior["cycle_id"]
    assert next(c for c in catalog["cycles"] if c["id"] == current["cycle_id"])["filenames"] == {
        "workforce": "Workforce-2026.csv", "pdp": "PDP-2026.csv"}
    with factory() as db:
        assert db.get(AppDataState, 1).active_cycle_id == current["cycle_id"]
        # Historical imports now retain their own Workforce independently.
        row = db.get(CycleWorkforceSnapshot, (prior["cycle_id"], "DEMO-A1"))
        row.data = {**row.data, "position_title": "Historical title only"}
        db.commit()
    def table(batch, kind, **params):
        response = client.get(f"/api/imports/data/{batch['cycle_id']}/{kind}", params=params)
        assert response.status_code == 200, response.text
        assert response.headers["Cache-Control"] == "no-store"
        return response.json()
    workforce = table(prior, "workforce", q="Historical title only")
    assert workforce["matched"] == 1 and "Historical title only" in workforce["rows"][0]
    assert table(current, "workforce", q="Historical title only")["matched"] == 0
    assert "App Role" not in workforce["columns"] and "Entra Object ID" not in workforce["columns"]
    before = table(current, "pdp", q="DEMO-A1")
    client.patch("/api/employees/DEMO-A1/calibration", json={"calibrated_rating": 4, "rationale": "Test decision"})
    after = table(current, "pdp", q="DEMO-A1")
    assert before == after  # This is an extract viewer, not a view of moderated ratings.
    prior_pdp = table(prior, "pdp", q="DEMO-A1")
    rating = after["columns"].index("Overall Goal Rating")
    assert {row[rating] for row in after["rows"]} == {3}
    assert {row[rating] for row in prior_pdp["rows"]} == {5}
    assert len(table(current, "workforce", limit=3)["rows"]) == 3
    first = table(current, "workforce", limit=3)["rows"]
    second = table(current, "workforce", limit=3, offset=3)["rows"]
    assert {r[0] for r in first}.isdisjoint({r[0] for r in second})
    assert client.get(f"/api/imports/data/{current['cycle_id']}/pdp", params={"limit": 1000}).status_code == 422
    assert client.get("/api/imports/data/missing/pdp").status_code == 404
    assert client.get(f"/api/imports/data/{current['cycle_id']}/unknown").status_code == 422
    with factory() as db:
        db.execute(delete(CycleWorkforceSnapshot).where(CycleWorkforceSnapshot.cycle_id == prior["cycle_id"]))
        db.commit()
    missing = table(prior, "workforce")
    assert missing["workforce_available"] is False and missing["rows"] == []
    # An older review with no retained Workforce never borrows today's names.
    assert all(row[1] is None for row in table(prior, "pdp")["rows"])


def test_full_extract_view_searches_all_rows_and_retains_comment_contributions(pilot):
    client, factory = pilot; login(client)
    pending = preview(client, variant="generated")
    ready = preview(client, variant="generated", excluded_pdp_ids=pending["unmatched_pdp_ids"], exclusion_reason="No Workforce match")
    commit(client, ready)
    wf = client.get(f"/api/imports/data/{ready['cycle_id']}/workforce").json()
    assert wf["total"] == 10 and len(wf["rows"]) == 10
    assert wf["workforce_available"] is True
    pdp = client.get(f"/api/imports/data/{ready['cycle_id']}/pdp").json()
    assert pdp["employee_count"] == 9 and pdp["total"] > 9
    with factory() as db:
        expected = sum(len(g["comments"]) for a in db.scalars(select(EmployeeAssessment)) for g in a.source["goals"])
    assert pdp["total"] == expected
    found = client.get(f"/api/imports/data/{ready['cycle_id']}/workforce", params={"q": "Casey Fiction"}).json()
    assert found["matched"] >= 1
    found = client.get(f"/api/imports/data/{ready['cycle_id']}/workforce", params={"q": "QA-A1"}).json()
    assert found["matched"] >= 1 and any(r[0] == "QA-A1" for r in found["rows"])
    assert client.get("/api/imports/data").json()["cycles"][0]["excluded_pdp_count"] == 2


def test_column_filters_cover_all_rows_combine_with_search_and_validate_columns(pilot):
    client, _ = pilot; login(client)
    batch = preview(client); commit(client, batch)
    url = f"/api/imports/data/{batch['cycle_id']}/workforce"
    all_rows = client.get(url, params={"limit": 100}).json()
    department = all_rows["columns"].index("Department")
    selected = all_rows["rows"][-1][department]
    params = {"filters": json.dumps({"Department": [value_token(selected)]})}
    filtered = client.get(url, params={**params, "limit": 1}).json()
    assert filtered["matched"] == sum(row[department] == selected for row in all_rows["rows"])
    assert filtered["matched"] > len(filtered["rows"])
    values = client.get(url + "/values", params={**params, "column": "Department"}).json()
    assert len(values["values"]) > 1  # A column's own filter does not hide its other choices.
    identifier = all_rows["rows"][-1][0]
    result = client.get(url, params={**params, "q": identifier}).json()
    assert any(row[0] == identifier for row in result["rows"])
    assert client.get(url, params={"filters": json.dumps({"Gender": [value_token("")]})}).status_code == 200
    for invalid in ['{"App Role":["administrator"]}', '{"Department":"Finance"}', '[]', 'not json']:
        assert client.get(url, params={"filters": invalid}).status_code == 422
    assert client.get(url + "/values", params={"column": "App Role"}).status_code == 422
    login(client, "demo-finance-manager")
    assert client.get(url + "/values", params={"column": "Department"}).status_code == 403


RESTRICTED_COLUMNS = {"Date of Birth", "Gross Amount", "Full Time Gross Amount", "Full Time Fixed Salary",
                      "Hourly Pay", "Currency", "Login Email", "Pay Grade"}


def test_workforce_extract_view_never_exposes_restricted_columns(pilot):
    client, factory = pilot; login(client)
    batch = preview(client); commit(client, batch)
    url = f"/api/imports/data/{batch['cycle_id']}/workforce"
    sentinel = "RESTRICTED-SENTINEL-VALUE"

    def check():
        body = client.get(url, params={"limit": 100})
        assert body.status_code == 200 and body.json()["rows"]
        assert not RESTRICTED_COLUMNS & set(body.json()["columns"])
        assert sentinel not in body.text
        for column in RESTRICTED_COLUMNS:  # filter values cannot be requested for them either
            assert client.get(url + "/values", params={"column": column}).status_code == 422

    # Current-format snapshots (with age), then legacy ones without an age key.
    check()
    with factory() as db:
        for row in db.scalars(select(CycleWorkforceSnapshot).where(CycleWorkforceSnapshot.cycle_id == batch["cycle_id"])):
            data = {k: v for k, v in row.data.items() if k != "age"}
            data.update({"pay_grade": sentinel, "gross_amount": sentinel, "login_email": sentinel,
                         "currency": sentinel, "birth_date": {"value": sentinel, "precision": "day"}})
            row.data = data
        db.commit()
    check()
