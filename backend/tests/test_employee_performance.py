from sqlalchemy import event

from app.models import ReviewCycle
from test_prototype import pilot, login
from test_cycle_imports import preview, commit


def load(client):
    login(client)
    blocked = preview(client, variant="generated")
    ready = preview(client, variant="generated", excluded_pdp_ids=blocked["unmatched_pdp_ids"],
                    exclusion_reason="No matching employee in the 2026 Workforce extract")
    commit(client, ready)
    return ready


def test_card_response_is_small_constant_query_count_and_preserves_ratings(pilot):
    client, factory = pilot; load(client)
    full = client.get("/api/employees").json()
    engine = factory.kw["bind"]
    queries = []
    def count(connection, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT"): queries.append(statement)
    event.listen(engine, "before_cursor_execute", count)
    try:
        response = client.get("/api/employees", params={"summary": True})
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert response.status_code == 200
    assert len(queries) <= 20  # The bound stays fixed as employee count increases.
    # Eligibility, reference-date tenure and searchable email add scalar metadata.
    # Historical Leader/Self scores add two scalar fields per card.
    # Visible ancestor IDs add compact hierarchy metadata for manager roll-ups.
    # Keep compact responses within the payload and compressed wire budgets.
    assert len(response.content) < 1_200_000
    import gzip
    assert len(gzip.compress(response.content)) < 100_000
    assert response.headers["content-encoding"] == "gzip"
    assert {v.strip().lower() for v in response.headers["vary"].split(",")} >= {"authorization", "accept-encoding"}
    assert response.headers["cache-control"] == "no-store"
    summaries = response.json()
    assert len(summaries) == len(full) == 10
    omitted = {"goals", "objectives", "overall_summary_comments", "comments_values", "comments_team_leadership", "self_overall", "self_values", "self_team", "evidence_loaded", "workforce_details"}
    for card, detailed in zip(summaries, full):
        assert {k: v for k, v in card.items() if k not in omitted} == {k: v for k, v in detailed.items() if k not in omitted}
        assert card["evidence_loaded"] is False and card["goals"] == card["objectives"] == []
        assert detailed["evidence_loaded"] is True
        assert all(card[k] is None for k in omitted - {"evidence_loaded", "goals", "objectives"})
    detail = client.get("/api/employees/QA-A1").json()
    assert detail["evidence_loaded"] and len(detail["goals"]) > 0
    assert detail == next(r for r in full if r["employee_id"] == "QA-A1")


def test_compact_lists_and_deferred_details_enforce_manager_and_session_scope(pilot):
    client, _ = pilot; load(client)
    client.put("/api/prototype/persona-mapping", json={"profile_id": "demo-finance-manager", "employee_id": "QA-FIN"})
    login(client, "demo-finance-manager")
    rows = client.get("/api/employees", params={"summary": True}).json()
    assert len(rows) == 4 and "QA-FIN" not in {r["employee_id"] for r in rows}
    assert client.get("/api/employees/QA-FIN").status_code == 404
    assert client.get("/api/employees/QA-MEM").status_code == 404
    session = client.post("/api/sessions", json={"name": "Confidential", "manager_employee_id": "QA-FIN"}).json()
    employee_id = rows[0]["employee_id"]
    assert client.put(f"/api/sessions/{session['id']}/exclusions/{employee_id}", json={"hidden": True}).status_code == 200
    scoped = client.get("/api/employees", params={"summary": True, "session_id": session["id"]}).json()
    assert len(scoped) == 3 and employee_id not in {r["employee_id"] for r in scoped}
    assert client.get(f"/api/employees/{employee_id}", params={"session_id": session["id"]}).status_code == 404
    assert client.get(f"/api/employees/{scoped[0]['employee_id']}", params={"session_id": session["id"]}).json()["evidence_loaded"] is True


def test_only_retired_seed_cycle_is_hidden_after_loading_shared_extracts(pilot):
    client, factory = pilot; ready = load(client)
    cycles = client.get("/api/review-cycles").json()
    assert cycles["active_cycle_id"] == ready["cycle_id"]
    assert "prototype-2026" not in {r["id"] for r in cycles["cycles"]}
    with factory() as db:
        assert db.get(ReviewCycle, "prototype-2026") is not None  # Retain trial history.
    # A genuinely loaded review is not hidden just because it uses the old label.
    commit(client, preview(client, cycle="2026 synthetic pilot", variant="generated",
           excluded_pdp_ids=["QA-UNMATCHED-1", "QA-UNMATCHED-2"], exclusion_reason="No matching employee in the 2026 Workforce extract"), activate=False)
    assert "prototype-2026" in {r["id"] for r in client.get("/api/review-cycles").json()["cycles"]}
