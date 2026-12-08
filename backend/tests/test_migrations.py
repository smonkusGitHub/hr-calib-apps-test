from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
import pytest
import sqlalchemy as sa

from app.config import settings
from app.database import Base
from app.seed import generate_records


@pytest.fixture
def migration_db(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migration.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    return config, sa.create_engine(url)


def test_new_database_and_repeated_upgrade_match_models(migration_db):
    config, engine = migration_db
    command.upgrade(config, "head")
    command.upgrade(config, "head")
    with engine.connect() as connection:
        assert connection.scalar(sa.text("select version_num from alembic_version")) == "0015"
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)
        assert differences == []


def test_adopts_legacy_schema_without_losing_ratings_or_objectives(migration_db):
    config, engine = migration_db
    command.upgrade(config, "0001")
    metadata = sa.MetaData()
    metadata.reflect(engine)
    row = generate_records()[0]
    row.pop("objectives")
    row["rating_overall_calibrated"] = 5
    row["rationale"] = "Existing calibration must survive"
    with engine.begin() as connection:
        connection.execute(metadata.tables["employees"].insert().values(**row))
        connection.execute(metadata.tables["objectives"].insert().values(
            employee_id=row["employee_id"], sort_order=0, objective_name="Existing objective", rating=4))
        connection.execute(sa.text("delete from alembic_version"))  # Simulate the original unversioned deployment.
    command.upgrade(config, "head")
    with engine.connect() as connection:
        saved = connection.execute(sa.text("select rating_overall_calibrated, rationale from employees")).one()
        assert tuple(saved) == (5, "Existing calibration must survive")
        assert connection.scalar(sa.text("select objective_name from objectives")) == "Existing objective"


def test_incomplete_legacy_schema_is_not_silently_adopted(migration_db):
    config, engine = migration_db
    with engine.begin() as connection:
        connection.execute(sa.text("create table employees (employee_id text primary key)"))
    with pytest.raises(RuntimeError, match="Incomplete legacy schema"):
        command.upgrade(config, "head")


def test_workforce_history_upgrade_copies_only_the_recoverable_current_year(migration_db):
    config, engine = migration_db
    command.upgrade(config, "0005")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.begin() as connection:
        for year in ["2025", "2026"]:
            connection.execute(metadata.tables["review_cycles"].insert().values(id=year, name=year, locked=False))
            connection.execute(metadata.tables["import_batches"].insert().values(id=year, cycle_id=year,
                source="manual_upload", actor_id="admin", status="committed", workforce_sha256="a" * 64,
                pdp_sha256="b" * 64, summary={}))
            row = generate_records()[0]; row.pop("objectives")
            row.update(employee_id=year, active=True, rationale="Keep decision", rating_overall_calibrated=5)
            connection.execute(metadata.tables["employees"].insert().values(**row))
            connection.execute(metadata.tables["workforce_snapshots"].insert().values(employee_id=year,
                batch_id=year, data={"employee_id": year, "first_name": "Original name"}))
        connection.execute(metadata.tables["app_data_state"].update().values(active_cycle_id="2026"))
    command.upgrade(config, "head")
    command.upgrade(config, "head")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.connect() as connection:
        rows = connection.execute(sa.select(metadata.tables["cycle_workforce_snapshots"])).all()
        assert len(rows) == 1 and rows[0].cycle_id == "2026" and rows[0].data["first_name"] == "Original name"
        assert connection.scalar(sa.text("select count(*) from workforce_snapshots")) == 2
        assert all(tuple(row) == (5, "Keep decision") for row in connection.execute(sa.text("select rating_overall_calibrated, rationale from employees")))


def test_recovers_team_choices_without_changing_hidden_ids_or_ratings(migration_db):
    config, engine = migration_db
    command.upgrade(config, "0004")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.begin() as connection:
        for employee_id in ["M", "A", "B", "C", "D", "X"]:
            row = generate_records()[0]; row.pop("objectives")
            row.update(employee_id=employee_id, rationale="Retain my rationale", rating_overall_calibrated=5)
            connection.execute(metadata.tables["employees"].insert().values(**row))
        connection.execute(metadata.tables["app_users"].insert().values(id="u", tenant_id="t", object_id="o", role="administrator", active=True))
        connection.execute(metadata.tables["calibration_sessions"].insert().values(id="s", name="Keep this session", manager_employee_id="M", owner_id="u", active=True, revision=9))
        for employee_id in ["A", "B", "D", "X"]:
            connection.execute(metadata.tables["session_exclusions"].insert().values(session_id="s", employee_id=employee_id))
        for action, detail in [("session_hide", {"employee_id": "B"}),
                               ("session_hide", {"employee_id": "A", "scope": "team", "include_self": True, "employee_ids": ["A", "B", "C", "D"]}),
                               ("session_restore", {"employee_id": "C"})]:
            connection.execute(metadata.tables["access_audit"].insert().values(actor_id="u", action=action, target_id="s", detail=detail))
    command.upgrade(config, "head")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.connect() as connection:
        choices = {row.employee_id: row for row in connection.execute(sa.select(metadata.tables["session_exclusion_choices"]))}
        assert set(choices) == {"A", "B", "X"}
        assert choices["A"].hide_self is True and set(choices["A"].team_employee_ids) == {"B", "D"}
        assert choices["B"].hide_self is True and choices["B"].team_employee_ids == []
        assert set(connection.scalars(sa.text("select employee_id from session_exclusions"))) == {"A", "B", "D", "X"}
        assert connection.scalar(sa.text("select revision from calibration_sessions")) == 9
        assert all(tuple(row) == (5, "Retain my rationale") for row in connection.execute(sa.text("select rating_overall_calibrated, rationale from employees")))


def test_email_backfill_copies_retained_workforce_email_and_never_invents_one(migration_db):
    config, engine = migration_db
    command.upgrade(config, "0011")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.begin() as connection:
        connection.execute(metadata.tables["review_cycles"].insert().values(id="2026", name="2026", locked=False))
        connection.execute(metadata.tables["import_batches"].insert().values(id="b", cycle_id="2026",
            source="manual_upload", actor_id="admin", status="committed", workforce_sha256="a" * 64,
            pdp_sha256="b" * 64, summary={}))
        snapshots = {"000101": {"email": "person.one@example.invalid"}, "000102": {"email": "   "},
                     "000103": {"first_name": "No email key"}, "000104": {"email": "x" * 300 + "@example.invalid"}}
        for employee_id in [*snapshots, "000105"]:  # 000105 has no snapshot at all
            row = generate_records()[0]; row.pop("objectives")
            row.update(employee_id=employee_id, active=True)
            connection.execute(metadata.tables["employees"].insert().values(**row))
        for employee_id, data in snapshots.items():
            connection.execute(metadata.tables["workforce_snapshots"].insert().values(employee_id=employee_id, batch_id="b", data=data))
    command.upgrade(config, "head")
    with engine.connect() as connection:
        emails = dict(connection.execute(sa.text("select employee_id, email from employees")).all())
        assert connection.scalar(sa.text("select count(*) from employee_identities")) == 0
    # Leading zeros intact; only a real retained email is copied; blank, missing or too long stay NULL.
    assert emails == {"000101": "person.one@example.invalid", "000102": None, "000103": None, "000104": None, "000105": None}


def test_olt_column_is_added_as_not_olt_for_every_existing_employee(migration_db):
    config, engine = migration_db
    command.upgrade(config, "0012")
    metadata = sa.MetaData(); metadata.reflect(engine)
    with engine.begin() as connection:
        for employee_id in ("000201", "000202"):
            row = generate_records()[0]; row.pop("objectives")
            row.update(employee_id=employee_id, active=True)
            connection.execute(metadata.tables["employees"].insert().values(**row))
    command.upgrade(config, "head")
    with engine.connect() as connection:
        flags = dict(connection.execute(sa.text("select employee_id, olt from employees")).all())
    assert {k: bool(v) for k, v in flags.items()} == {"000201": False, "000202": False}
