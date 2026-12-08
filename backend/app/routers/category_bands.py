from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session
from ..auth import require_admin, require_user
from ..database import get_db
from ..models import PublishedContent, AccessAudit
from ..category_bands import KEY, read_bands
from ..import_service import lock_data

router = APIRouter(prefix="/api/settings")
class Band(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    upper: float | None = Field(default=None, gt=0, le=150, allow_inf_nan=False)
    @field_validator("label")
    @classmethod
    def clean_label(cls, value):
        if not value.strip(): raise ValueError("Supply a band label")
        return value.strip()
class Bands(BaseModel):
    revision: int = Field(ge=0)
    age: list[Band] = Field(min_length=2, max_length=12)
    tenure: list[Band] = Field(min_length=2, max_length=12)
    @model_validator(mode="after")
    def ordered(self):
        for bands in (self.age, self.tenure):
            if bands[-1].upper is not None or any(b.upper is None for b in bands[:-1]):
                raise ValueError("Only the final band must have no upper limit")
            if len({b.label.casefold() for b in bands}) != len(bands):
                raise ValueError("Band labels must be unique")
            limits = [b.upper for b in bands[:-1]]
            if any(a >= b for a,b in zip(limits, limits[1:])):
                raise ValueError("Band limits must increase in order")
        return self

@router.get("/category-bands")
def get_bands(actor=Depends(require_user), db: Session=Depends(get_db)):
    return read_bands(db)

@router.put("/category-bands")
def save_bands(body: Bands, actor=Depends(require_admin), db: Session=Depends(get_db)):
    lock_data(db)
    record = db.get(PublishedContent, KEY)
    if body.revision != (record.revision if record else 0):
        raise HTTPException(409, "Bands changed. Reload before saving.")
    data = body.model_dump(exclude={"revision"})
    if record:
        record.data = data; record.revision += 1
    else:
        record = PublishedContent(key=KEY, data=data, revision=1); db.add(record)
    db.add(AccessAudit(actor_id=actor.id, action="category_bands_saved", target_id=KEY, detail={"revision":record.revision}))
    db.commit()
    return {"revision":record.revision, **data}
