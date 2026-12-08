from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text

from app.schema_check import ALEMBIC_INI, schema_is_current


def heads():
    return ScriptDirectory.from_config(Config(str(ALEMBIC_INI))).get_heads()


def test_unmigrated_database_is_not_current():
    with create_engine("sqlite:///:memory:").connect() as connection:
        assert not schema_is_current(connection)


def test_database_at_the_packaged_head_is_current():
    with create_engine("sqlite:///:memory:").connect() as connection:
        connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) PRIMARY KEY)"))
        for head in heads():
            connection.execute(text("INSERT INTO alembic_version VALUES (:head)"), {"head": head})
        assert schema_is_current(connection)


def test_database_at_an_older_revision_is_not_current():
    with create_engine("sqlite:///:memory:").connect() as connection:
        connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) PRIMARY KEY)"))
        connection.execute(text("INSERT INTO alembic_version VALUES ('0000_not_the_head')"))
        assert not schema_is_current(connection)
