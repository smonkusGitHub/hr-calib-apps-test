"""Configure -> Data maintenance for administrators: Clear calibrated data and Reset data.

Thin routes; the work and its rules live in app/data_maintenance.py. Company mode, no prototype mode needed.
"""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..database import get_db
from ..models import AppUser
from .. import data_maintenance as maintenance

router = APIRouter(prefix="/api/admin/data")


class Confirmation(BaseModel):
    confirmation: str = Field(max_length=10)
    token: str = Field(min_length=64, max_length=64)


@router.get("/clear-calibrations/preview")
def clear_preview(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return maintenance.clear_preview(db)


@router.post("/clear-calibrations")
def clear_calibrations(body: Confirmation, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    try:
        result = maintenance.clear_calibrated_data(db, actor, body.confirmation, body.token)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


@router.get("/reset/preview")
def reset_preview(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return maintenance.reset_preview(db)


@router.post("/reset")
def reset(body: Confirmation, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    try:
        result = maintenance.reset_data(db, actor, body.confirmation, body.token)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
