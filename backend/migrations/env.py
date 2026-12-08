from alembic import context
from sqlalchemy import text

from app.config import settings
from app.database import Base, create_database_engine
from app import models  # noqa: F401: register tables

target_metadata = Base.metadata

if context.is_offline_mode():
    # Production SQL scripts for a database administrator to run by hand (scripts/generate-database-scripts.py).
    # Offline output never connects to a database. The generator adds the transaction, the
    # version guard and the app-role grants around it, so Alembic emits no BEGIN/COMMIT here.
    context.configure(dialect_name="postgresql", target_metadata=target_metadata, literal_binds=True,
                      render_as_batch=True, transactional_ddl=False)
    with context.begin_transaction():
        context.run_migrations()
else:
    # Same sign-in as the app: password, or an Entra token (managed identity or an Azure CLI login).
    engine = create_database_engine(settings)
    with engine.connect() as connection:
        with connection.begin():
            if connection.dialect.name == "postgresql":
                # Serialize startup upgrades when App Service starts multiple workers.
                connection.execute(text("SELECT pg_advisory_xact_lock(2147305180)"))
            context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=True)
            with context.begin_transaction():
                context.run_migrations()
