"""Explicit first-admin bootstrap; never grant roles from an HR extract."""
import argparse
from uuid import UUID, uuid4

from sqlalchemy import select

from .config import settings
from .database import SessionLocal
from .models import AppUser


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object-id", required=True, type=UUID)
    args = parser.parse_args()
    tenant = str(UUID(settings.entra_tenant_id))
    with SessionLocal() as db:
        if db.scalar(select(AppUser.id).limit(1)):
            parser.error("Users already exist; subsequent grants must be made by an administrator")
        db.add(AppUser(id=str(uuid4()), tenant_id=tenant, object_id=str(args.object_id),
                       role="administrator", active=True))
        db.commit()
    print("Initial administrator registered. Sign in with the matching Microsoft account.")


if __name__ == "__main__":
    main()
