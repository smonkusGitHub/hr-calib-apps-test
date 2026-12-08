from sqlalchemy import select
from app.models import AccessAudit, EmployeeAssessment, ReviewCycle
from test_prototype import pilot, login
from test_cycle_imports import preview, commit


def test_targets_are_per_year_persistent_audited_and_do_not_change_ratings(pilot):
    client, factory = pilot; login(client)
    current = preview(client); commit(client, current)
    prior = preview(client, "2025"); commit(client, prior, activate=False)
    with factory() as db:
        before = [(a.id, a.source, a.calibrated_rating, a.rationale) for a in db.scalars(select(EmployeeAssessment))]
    revision = client.get("/api/review-cycles").json()["revision"]
    assert client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"target_distribution": [2, 8, 70, 15, 5]}).status_code == 200
    assert client.patch(f"/api/review-cycles/{prior['cycle_id']}", json={"target_distribution": [1.25, 8.75, 70, 15, 5]}).status_code == 200
    years = client.get("/api/review-cycles").json()
    assert years["revision"] == revision + 2
    assert {c["name"]: c["target_distribution"] for c in years["cycles"]} == {"2026": [2, 8, 70, 15, 5], "2025": [1.25, 8.75, 70, 15, 5]}
    with factory() as db:
        assert db.get(ReviewCycle, current["cycle_id"]).target_distribution == [2, 8, 70, 15, 5]
        assert before == [(a.id, a.source, a.calibrated_rating, a.rationale) for a in db.scalars(select(EmployeeAssessment))]
        assert len(list(db.scalars(select(AccessAudit).where(AccessAudit.action == "review_cycle_changed")))) == 2
    login(client, "demo-finance-manager")
    assert any(c["target_distribution"] == [2, 8, 70, 15, 5] for c in client.get("/api/review-cycles").json()["cycles"])
    assert client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"target_distribution": [5, 15, 60, 15, 5]}).status_code == 403
    login(client, "demo-hr-partner")
    assert client.patch(f"/api/review-cycles/{current['cycle_id']}", json={"target_distribution": None}).status_code == 403


def test_targets_reject_wrong_totals_scales_precision_and_locked_changes(pilot):
    client, _ = pilot; login(client)
    current = preview(client); commit(client, current)
    url = f"/api/review-cycles/{current['cycle_id']}"
    for weights in [[2, 8, 69, 15, 5], [5, 15, 60, 20], [0, 0, 0, 0, 0, 100], [-1, 11, 70, 15, 5],
                    [101, 0, 0, 0, -1], [1.001, 8.999, 70, 15, 5], ["NaN", 10, 70, 15, 5], ["Infinity", 10, 70, 15, 5]]:
        assert client.patch(url, json={"target_distribution": weights}).status_code == 422
    assert client.patch(url, json={"target_distribution": [0, 0, 100, 0, 0]}).status_code == 200
    assert client.patch(url, json={"locked": True}).status_code == 200
    assert client.patch(url, json={"target_distribution": [2, 8, 70, 15, 5]}).status_code == 409
    assert client.patch(url, json={"target_distribution": None}).status_code == 409
    assert client.patch(url, json={"locked": False}).status_code == 200
    assert client.patch(url, json={"target_distribution": None}).status_code == 200
