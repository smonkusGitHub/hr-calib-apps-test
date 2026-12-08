from datetime import date, datetime
import pytest
from test_access import workspace
from app.models import AppDataState, ReviewCycle, ImportBatch, WorkforceSnapshot, EmployeeAssessment, ReviewDecision
from app.review_rules import automatic_exclusion, tenure
from app.extract_view import filtered_rows, value_token


def test_boundary_and_plan_eligibility():
    empty = {"overall": {"value": None}, "goals": []}
    assert not automatic_exclusion("2026", "2026-07-31", empty)
    assert automatic_exclusion("2026", "2026-08-01", empty)
    assert not automatic_exclusion("2026", "2026-08-01", {**empty, "overall": {"value": 3}})
    assert not automatic_exclusion("2026", "2026-08-01", {**empty, "goals": [{"name": "Deliver project"}]})
    assert tenure("2026-07-31", date(2026, 10, 31))[1] == 3
    assert tenure("2026-08-31", date(2026, 9, 30))[1] == 0
    assert tenure(None, date(2026, 10, 31)) == (None, None)


def configure(db, user):
    db.add(ReviewCycle(id="review", name="2026", locked=False))
    db.flush()
    db.add(ImportBatch(id="batch", cycle_id="review", source="manual", workforce_sha256="a" * 64,
        pdp_sha256="b" * 64, status="committed", actor_id=user.id, summary={}, created_at=datetime(2026, 10, 31)))
    db.flush()
    for eid, start in [("A", "2026-07-31"), ("B", "2026-08-01")]:
        db.add(WorkforceSnapshot(employee_id=eid, batch_id="batch", data={"start_date": {"value": start}}))
        db.add(EmployeeAssessment(id="assessment" + eid, employee_id=eid, cycle_id="review", batch_id="batch", source={"overall": {"value": None, "status": "missing"}, "calculated": None, "goals": []}, calibrated_rating=None, rationale=""))
    state = db.get(AppDataState, 1)
    if state: state.active_cycle_id = "review"
    else: db.add(AppDataState(id=1, active_cycle_id="review", revision=0))
    db.commit()


def test_manual_eligibility_is_scoped_locked_and_survives_source_replacement(workspace):
    client, db, users, current, app = workspace
    configure(db, users["admin"])
    rows = {r["employee_id"]: r for r in client.get("/api/employees").json()}
    assert not rows["A"]["review_excluded"] and rows["B"]["review_excluded"]
    assert rows["A"]["tenure_months"] == 3
    response = client.put("/api/employees/B/eligibility", json={"excluded": False})
    assert response.status_code == 200, response.text
    assert not response.json()["review_excluded"]
    db.get(EmployeeAssessment, "assessmentB").source = {"overall": {"value": None, "status": "missing"}, "goals": [], "calculated": 2}
    db.commit()
    assert not client.get("/api/employees/B").json()["review_excluded"]
    assert client.put("/api/employees/C/eligibility", json={"excluded": True}).status_code == 404
    assert client.put("/api/employees/A/eligibility", json={"excluded": True, "reason": "Parental leave"}).json()["exclusion_reason"] == "Parental leave"
    movement = client.get("/api/metrics/movement").json()
    assert movement["total"] == 3  # A remains represented in No Rating; B and H remain visible.
    assert movement["noRating"] >= 1
    db.get(ReviewCycle, "review").locked = True; db.commit()
    assert client.put("/api/employees/A/eligibility", json={"excluded": False}).status_code == 409


def test_content_admin_permissions_concurrency_and_safe_images(workspace):
    client, db, users, current, app = workspace
    body = {"revision": 0, "tabs": [{"id": "guidance", "label": "Guidance", "blocks": [{"kind": "paragraph", "text": "Published guidance"}]}]}
    assert client.put("/api/content/about", json=body).status_code == 403
    current["user"] = users["admin"]
    assert client.put("/api/content/about", json=body).status_code == 200
    assert client.put("/api/content/about", json=body).status_code == 409
    body["revision"] = 1
    body["tabs"][0]["blocks"] = [{"kind": "image", "image": "data:image/svg+xml;base64,PHN2Zz4="}]
    assert client.put("/api/content/about", json=body).status_code == 422
    current["user"] = users["manager"]
    assert client.get("/api/content/about").json()["tabs"][0]["blocks"][0]["text"] == "Published guidance"


def test_column_conditions_and_multiword_search():
    columns = ["Employee", "Score", "Start Date"]
    rows = [["First Last", "3.5", "2026-08-01"], ["Other Person", None, "2026-07-31"]]
    assert filtered_rows(columns, rows, "Last First", {"Score": {"op": "between", "values": ["3", "4"]}}) == rows[:1]
    assert filtered_rows(columns, rows, "", {"Start Date": {"op": "gte", "values": ["2026-08-01"]}}) == rows[:1]
    assert filtered_rows(columns, rows, "", {"Score": {"op": "blank", "values": []}}) == rows[1:]
    assert filtered_rows(columns, rows, "", {"Employee": [value_token("First Last")]}) == rows[:1]


def test_category_moves_are_atomic_persistent_and_preserve_source(workspace):
    client, db, users, current, app = workspace
    configure(db, users["admin"])
    # B starts in the automatic new-hire category, with an unrated assessment.
    assert client.get("/api/employees/B").json()["review_excluded"]
    moved = client.patch("/api/employees/B/calibration", json={"calibrated_rating": 3, "include_in_review": True})
    assert moved.status_code == 200, moved.text
    assert not moved.json()["review_excluded"] and moved.json()["rating_overall_calibrated"] == 3
    assert client.get("/api/employees/B").json()["rating_overall_current"] is None
    assert client.put("/api/employees/B/eligibility", json={"excluded": True, "reason": "New hire"}).json()["review_excluded"]
    # A failed assignment must not restore eligibility as a separate partial write.
    assert client.patch("/api/employees/B/calibration", json={"calibrated_rating": 9, "include_in_review": True}).status_code == 422
    assert client.get("/api/employees/B").json()["review_excluded"]
    restored = client.patch("/api/employees/B/calibration", json={"calibrated_rating": None, "include_in_review": True})
    assert not restored.json()["review_excluded"] and restored.json()["rating_overall_calibrated"] is None
    # A later read/reimport still respects explicit manual inclusion.
    db.expire_all()
    assert not client.get("/api/employees/B").json()["review_excluded"]


def test_visual_pages_roundtrip_nested_webparts_and_reject_unsafe_layouts(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    text = {"type": "Text", "props": {"id": "text-1", "body": "<p>A published <strong>message</strong></p>"}}
    page = {"root": {"props": {}}, "content": [{"type": "Columns", "props": {"id": "cols-1", "ratio": "equal", "left": [text], "right": [{"type": "Callout", "props": {"id": "callout-1", "title": "Remember", "body": "<p>Evidence matters</p>", "tone": "info"}}]}}]}
    body = {"revision": 0, "tabs": [{"id": "guide", "label": "Guide", "page": page}]}
    saved = client.put("/api/content/about", json=body)
    assert saved.status_code == 200, saved.text
    assert client.get("/api/content/about").json()["tabs"][0]["page"] == page
    body["revision"] = 1
    page["content"] = [{"type": "Button", "props": {"id": "bad", "label": "Unsafe", "url": "javascript:alert(1)"}}]
    assert client.put("/api/content/about", json=body).status_code == 422
    page["content"] = [{"type": "Script", "props": {"id": "bad"}}]
    assert client.put("/api/content/about", json=body).status_code == 422
    # Existing four-part documents remain valid and are converted in the UI.
    assert client.put("/api/content/about", json={"revision": 1, "tabs": [{"id": "guide", "label": "Guide", "blocks": [{"kind": "paragraph", "text": "Existing content"}]}]}).status_code == 200


def test_images_placement_and_illustrations_roundtrip(workspace):
    import base64
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    image = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 600000).decode()
    parts = [{"type": "Image", "props": {"id": "image-1", "image": image, "caption": "Imported image", "width": 50, "align": "right", "height": 300, "fit": "contain"}}, {"type": "Illustration", "props": {"id": "illustration-1", "variant": "kanban", "width": 100, "align": "center"}}]
    body = {"revision": 0, "tabs": [{"id": "matrix", "label": "Calibrate", "page": {"root": {"props": {}}, "content": parts}}]}
    saved = client.put("/api/content/about", json=body)
    assert saved.status_code == 200, saved.text[:500]
    loaded = client.get("/api/content/about").json()["tabs"][0]["page"]["content"]
    assert loaded == parts
    body["revision"] = 1
    parts[0]["props"]["width"] = 150
    assert client.put("/api/content/about", json=body).status_code == 422
    parts[0]["props"]["width"] = 50
    parts[1]["props"]["variant"] = "arbitrary-html"
    assert client.put("/api/content/about", json=body).status_code == 422


def test_definition_webparts_sync_shared_guidance_and_preserve_other_ratings(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    definitions = [dict(v=v, label=f"Rating {v}", def_text="Existing", practice="Guidance") for v in range(1, 6)]
    part = {"type": "RatingDefinition", "props": {"id": "rating-3", "rating": "3", "label": "Performing well", "definition": "Updated", "practice": "Clear evidence"}}
    page = {"content": [{"type": "Section", "props": {"id": "section", "tone": "soft", "content": [part]}}]}
    body = {"revision": 0, "definitions": definitions, "tabs": [{"id": "definitions", "label": "Definitions", "page": page}]}
    saved = client.put("/api/content/definitions", json=body)
    assert saved.status_code == 200, saved.text
    loaded = client.get("/api/content/definitions").json()
    assert loaded["tabs"][0]["page"] == page
    assert loaded["definitions"][2]["label"] == "Performing well"
    assert loaded["definitions"][0]["def_text"] == "Existing"
    assert client.get("/api/content/about").json()["revision"] == 0
    assert client.put("/api/content/definitions", json=body).status_code == 409
    body["revision"] = 1
    part["props"]["rating"] = "6"
    assert client.put("/api/content/definitions", json=body).status_code == 422
    part["props"]["rating"] = "3"
    page["content"].append({"type": "RatingDefinition", "props": {**part["props"], "id": "duplicate-rating"}})
    assert client.put("/api/content/definitions", json=body).status_code == 422


def test_definition_matrix_publishes_guidance(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    ratings = [dict(rating=str(v), label=f"Rating {v}", definition="Definition", practice="Guidance", leadership="Lead") for v in range(1,6)]
    body = {"revision":0,"tabs":[{"id":"definitions","label":"Definitions","page":{"content":[{"type":"DefinitionMatrix","props":{"id":"matrix","ratings":ratings,"headings":{"leadership":"Leading others"}}}]}}]}
    saved = client.put("/api/content/definitions",json=body)
    assert saved.status_code == 200, saved.text
    assert saved.json()["tabs"][0]["page"]["content"][0]["props"]["headings"]["leadership"] == "Leading others"
    assert len(saved.json()["definitions"]) == 5
    assert saved.json()["definitions"][2]["leadership"] == "Lead"
    body["revision"] = 1
    ratings[0]["rating"] = "3"
    assert client.put("/api/content/definitions",json=body).status_code == 422


@pytest.mark.parametrize("reason", ["Rating standard applied too generously", "Rating standard applied too strictly", "Inconsistent treatment across comparable roles", "Contribution overlooked or overstated", "Too much emphasis on one event or period", "Results and behaviours assessed unevenly", "No rating provided", "Other"])
def test_new_calibration_rationales_save_and_reload(workspace, reason):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    configure(db, users["admin"])
    text = "The evidence supports rating 3 against agreed role expectations."
    response = client.patch("/api/employees/A/calibration", json={"calibrated_rating":3,"rationale":text,"rationale_reason":reason})
    assert response.status_code == 200, response.text
    db.expire_all()
    saved = client.get("/api/employees/A").json()
    assert saved["rationale"] == text
    assert saved["rationale_reason"] == reason
    assert saved["rating_overall_calibrated"] == 3


def test_employee_detail_returns_prior_pdp_without_adding_evidence_to_cards(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    configure(db, users["admin"])
    db.add(ReviewCycle(id="previous",name="2025",locked=True));db.flush()
    db.get(ReviewCycle,"review").previous_cycle_id="previous"
    db.add(EmployeeAssessment(id="prior-A",employee_id="A",cycle_id="previous",batch_id="batch",source={"overall":{"value":4,"status":"rated"},"calculated":3.5,"goals":[],"overall_review":{"reviewer_comment":"Prior leader evidence","employee_comment":"Prior employee evidence"}},calibrated_rating=4,rationale=""))
    db.commit()
    payload=client.get("/api/employees/A").json()
    assert payload["historical_pdp"]["cycle"] == "2025"
    assert payload["historical_pdp"]["overall"] == 4
    assert payload["historical_pdp"]["reviewer_comment"] == "Prior leader evidence"
    assert payload["historical_pdp"]["employee_comment"] == "Prior employee evidence"
    assert client.get("/api/employees/B").json()["historical_pdp"] is None


def test_every_allowed_reason_fits_its_column():
    # PostgreSQL rejects over-long strings (SQLite does not), so check lengths against the model.
    from app.models import ReviewDecision
    from app.review_rules import REASONS, RATIONALE_REASONS
    for column, allowed in (("exclusion_reason", REASONS), ("rationale_reason", RATIONALE_REASONS)):
        limit = ReviewDecision.__table__.c[column].type.length
        assert all(len(reason) <= limit for reason in allowed), (column, max(allowed, key=len))
