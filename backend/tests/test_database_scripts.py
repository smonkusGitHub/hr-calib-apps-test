"""The hand-run production database scripts (database/upgrades) stay in step with the migrations.

scripts/verify-database-scripts.sh additionally runs them on a real PostgreSQL in CI.
"""
import importlib.util
import os
from pathlib import Path
import re

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("database_scripts", ROOT / "scripts/generate-database-scripts.py")
generator = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(generator)

APP_ROLE = '"id-app-hr-calib-prod-ae-01"'


@pytest.fixture(scope="module")
def scripts():
    with pytest.MonkeyPatch.context() as patch:
        # The generator pins harmless settings in the environment; restore them for other tests.
        for name in ("DATABASE_URL", "DEPLOYMENT_PROFILE", "DATABASE_AUTH"):
            patch.setenv(name, os.environ.get(name, ""))
        yield generator.render_scripts()


def migrations():
    script = ScriptDirectory.from_config(Config(str(ROOT / "backend/alembic.ini")))
    return list(reversed(list(script.walk_revisions())))


def statements(sql):
    """SQL statements in order, without comments, so tests can check what runs first and last."""
    code = "\n".join(line for line in sql.splitlines() if not line.lstrip().startswith("--"))
    parts, current, in_body = [], [], False
    for token in re.split(r"(\$\$|;)", code):
        if token == ";" and not in_body:
            parts.append("".join(current).strip())
            current = []
            continue
        if token == "$$":
            in_body = not in_body  # semicolons inside a DO $$ ... $$ body don't end the statement
        current.append(token)
    return [part for part in parts if part]


def test_committed_scripts_match_the_migrations(scripts, capsys):
    # Fails when a migration changes without regenerating: python scripts/generate-database-scripts.py
    assert generator.main(["--check"]) == 0, capsys.readouterr().err


def test_every_migration_has_one_script_in_order(scripts):
    revisions = migrations()
    assert list(scripts) == [f"{Path(revision.path).stem}.sql" for revision in revisions]
    assert list(scripts) == sorted(scripts)
    assert all(name[:4] == revision.revision for name, revision in zip(scripts, revisions))


@pytest.mark.parametrize("index", range(len(migrations())))
def test_each_script_is_one_guarded_transaction_ending_with_app_grants(scripts, index):
    revision = migrations()[index]
    sql = scripts[f"{Path(revision.path).stem}.sql"]
    steps = statements(sql)
    assert steps[0] == "BEGIN"
    assert steps[-1] == "COMMIT"
    assert sql.count("BEGIN;") == 1 and sql.count("COMMIT;") == 1
    guard = steps[1]
    assert guard.startswith("DO $$") and "RAISE EXCEPTION" in guard
    expected = "NULL" if revision.down_revision is None else f"'{revision.down_revision}'"
    assert f"IS DISTINCT FROM {expected} THEN" in guard
    if revision.down_revision is None:
        assert "INSERT INTO alembic_version (version_num) VALUES ('0001')" in sql
    else:
        assert (f"UPDATE alembic_version SET version_num='{revision.revision}'"
                f" WHERE alembic_version.version_num = '{revision.down_revision}'") in sql
    assert steps[-4:-1] == [
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {APP_ROLE}",
        f"GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {APP_ROLE}",
        f"REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {APP_ROLE}",
    ]


def test_scripts_never_grant_schema_changes_or_drop_data(scripts):
    for name, sql in scripts.items():
        upper = sql.upper()
        assert "DROP TABLE" not in upper and "TRUNCATE" not in upper and "DELETE FROM" not in upper, name
        assert "GRANT ALL" not in upper and "ON SCHEMA" not in upper and "OWNER TO" not in upper, name


@pytest.mark.parametrize("name,guarded_table", [
    ("0001_legacy.sql", "to_regclass('employees') IS NOT NULL"),
    ("0005_exclusion_choices.sql", "SELECT 1 FROM session_exclusions"),
    ("0006_cycle_workforce.sql", "SELECT 1 FROM workforce_snapshots"),
])
def test_migrations_that_need_python_over_existing_data_refuse_it_in_sql(scripts, name, guarded_table):
    # Online, these migrations adopt or copy existing rows. As SQL they're only valid without such rows.
    guard = next(step for step in statements(scripts[name]) if guarded_table in step)
    assert "RAISE EXCEPTION" in guard and "online" in guard


def test_scripts_are_plain_lf_text_without_trailing_spaces(scripts):
    for name, sql in scripts.items():
        assert "\r" not in sql and sql.endswith("COMMIT;\n"), name
        assert not any(line != line.rstrip() for line in sql.splitlines()), name


@pytest.fixture
def verify(scripts):
    with pytest.MonkeyPatch.context() as patch:
        for name in ("DATABASE_URL", "DEPLOYMENT_PROFILE", "DATABASE_AUTH"):
            patch.setenv(name, os.environ.get(name, ""))
        yield generator.render_verify(migrations()[-1].revision)


def test_check_reports_a_stale_or_unknown_script(scripts, verify, tmp_path, monkeypatch, capsys):
    upgrades = tmp_path / "upgrades"
    upgrades.mkdir()
    for name, sql in scripts.items():
        (upgrades / name).write_text(sql, encoding="utf-8", newline="\n")
    (tmp_path / "verify-schema.sql").write_text(verify, encoding="utf-8", newline="\n")
    monkeypatch.setattr(generator, "render_scripts", lambda: scripts)
    monkeypatch.setattr(generator, "render_verify", lambda head: verify)
    monkeypatch.setattr(generator, "OUTPUT", upgrades)
    monkeypatch.setattr(generator, "VERIFY", tmp_path / "verify-schema.sql")
    assert generator.main(["--check"]) == 0
    first = upgrades / next(iter(scripts))
    first.write_text(first.read_text(encoding="utf-8") + "-- edited by hand\n", encoding="utf-8")
    (upgrades / "0999_unknown.sql").write_text("SELECT 1;\n", encoding="utf-8")
    (tmp_path / "verify-schema.sql").unlink()
    assert generator.main(["--check"]) == 1
    err = capsys.readouterr().err
    assert f"Out of date: database/upgrades/{first.name}" in err
    assert "No migration for: database/upgrades/0999_unknown.sql" in err
    assert "Out of date: database/verify-schema.sql" in err


def test_schema_check_expects_every_model_table_at_the_latest_version(verify):
    from app import models  # noqa: F401
    from app.database import Base

    head = migrations()[-1].revision
    expected = {table.name: len(table.columns) for table in Base.metadata.sorted_tables}
    for name, columns in expected.items():
        assert f"('{name}', {columns})" in verify
    assert "('alembic_version', 1)" in verify
    total = len(expected) + 1
    assert f"'{total} expected, found '" in verify and f"count(*) = {total} THEN" in verify
    assert f"expected {head}, found" in verify and f"= '{head}' THEN" in verify
    assert f"' of {len(expected)} tables'" in verify
    assert f"'{APP_ROLE.strip(chr(34))}'::text AS role" in verify


def test_schema_check_only_reads(verify):
    code = "\n".join(line for line in verify.splitlines() if not line.lstrip().startswith("--")).upper()
    for word in ("INSERT", "UPDATE ", "DELETE ", "CREATE", "ALTER", "DROP", "GRANT", "REVOKE", "TRUNCATE", "BEGIN", "COMMIT"):
        # Privilege names appear only as quoted arguments to has_*_privilege.
        bare = re.sub(r"'[^']*'", "''", code)
        assert word not in bare, word
    assert code.lstrip().startswith("WITH ") and code.rstrip().endswith(";")
    assert code.count(";") == 1


def test_generation_ignores_a_real_database_in_the_environment(monkeypatch):
    # A developer's company settings mustn't leak into, or block, offline generation.
    monkeypatch.setenv("DEPLOYMENT_PROFILE", "company_azure")
    monkeypatch.setenv("DATABASE_URL", "postgresql://someone@prod.example.invalid/db?sslmode=verify-full")
    generator._isolate_settings()
    assert os.environ["DATABASE_URL"] == "sqlite://"
    assert os.environ["DEPLOYMENT_PROFILE"] == "development"


def test_first_administrator_script_is_a_guarded_one_off_with_no_real_identity():
    sql = (ROOT / "database/first-administrator.sql").read_text(encoding="utf-8")
    steps = statements(sql)
    assert steps[0] == "BEGIN" and steps[2] == "COMMIT"
    block = steps[1]
    assert "admin_object_id text := 'PASTE-ENTRA-OBJECT-ID-HERE'" in block
    # The committed script must never carry a person's Object ID: the only UUID is the tenant.
    ids = set(re.findall(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", sql))
    assert ids == {"8d38bb39-597f-45b8-8be9-24005692c305"}
    assert "IF EXISTS (SELECT 1 FROM app_users) THEN" in block and "RAISE EXCEPTION" in block
    assert "to_regclass('app_users') IS NULL" in block
    # Exactly one administrator row, stored as the app compares identities (lower-case UUID text).
    assert block.count("INSERT INTO") == 1
    assert "'administrator', true" in block and "admin_object_id::uuid::text" in block
    for word in ("UPDATE ", "DELETE ", "DROP", "GRANT", "ALTER", "TRUNCATE"):
        assert word not in block.upper(), word
