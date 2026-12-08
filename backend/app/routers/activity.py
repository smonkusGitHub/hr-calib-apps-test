from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..activity import activity_entries
from ..auth import require_admin
from ..database import get_db
from ..models import AppUser
from ..schemas import ActivityEntryOut

router = APIRouter(prefix="/api")


@router.get("/admin/activity", response_model=list[ActivityEntryOut])
def activity(limit: int = Query(200, ge=1, le=500), offset: int = Query(0, ge=0, le=10000),
             actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Newest-first uploads, access changes and calibration decisions. Administrators only."""
    return activity_entries(db, limit=limit, offset=offset)
