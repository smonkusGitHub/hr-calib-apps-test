import os

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from app.database import Base, SessionLocal, engine
from app.seed import seed_if_empty

Base.metadata.create_all(bind=engine)
_db = SessionLocal()
try:
    seed_if_empty(_db)
finally:
    _db.close()
