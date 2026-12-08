"""Fail startup when the database schema is not at this release's Alembic head.

Company Azure runs migrations from the deployment pipeline as a schema-owner identity;
the app identity only reads and writes data, so startup verifies instead of upgrading.
"""
import sys
from pathlib import Path

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.engine import Connection

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


def schema_is_current(connection: Connection, ini: Path = ALEMBIC_INI) -> bool:
    expected = set(ScriptDirectory.from_config(Config(str(ini))).get_heads())
    current = set(MigrationContext.configure(connection).get_current_heads())
    return current == expected


def main() -> int:
    from .database import engine

    with engine.connect() as connection:
        current = schema_is_current(connection)
    if current:
        print("Database schema is current")
        return 0
    print("Database schema does not match this release. Run the deployment pipeline's migration step.",
          file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
