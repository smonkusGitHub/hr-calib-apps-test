"""Validated, administrator-published organisation colour theme."""
import json
from pathlib import Path
from fastapi import APIRouter,Depends,HTTPException
from pydantic import BaseModel,Field,model_validator
from sqlalchemy.orm import Session
from ..auth import require_admin,require_user
from ..database import get_db
from ..models import PublishedContent,AccessAudit
from ..import_service import lock_data
import re
DEFAULTS=json.loads((Path(__file__).parents[1]/'theme_defaults.json').read_text())
KEY='theme'
router=APIRouter(prefix='/api/settings')
class ThemeBody(BaseModel):
    revision:int=Field(ge=0)
    colors:dict[str,str]=Field(max_length=64)
    @model_validator(mode='after')
    def validate_colors(self):
        if set(self.colors)!=set(DEFAULTS) or any(not re.fullmatch(r'#[0-9a-fA-F]{6}',value) for value in self.colors.values()):
            raise ValueError('Choose a six-digit hex colour for every theme setting')
        def luminance(color):
            values=[int(color[i:i+2],16)/255 for i in (1,3,5)]
            values=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in values]
            return sum(v*w for v,w in zip(values,(.2126,.7152,.0722)))
        for text,surface in [('text','surface'),('text','canvas'),('text','surfaceMuted'),('mutedText','surface'),('mutedText','canvas'),('accent','surface'),('mutedText','surfaceMuted'),('primaryText','primary'),('changeText','changeBackground')]:
            a,b=luminance(self.colors[text]),luminance(self.colors[surface])
            if (max(a,b)+.05)/(min(a,b)+.05)<4.5:
                raise ValueError('Choose colours with enough contrast for readable text')
        return self
@router.get('/theme')
def read_theme(actor=Depends(require_user),db:Session=Depends(get_db)):
    record=db.get(PublishedContent,KEY)
    return {'revision':record.revision,'colors':record.data['colors']} if record else {'revision':0,'colors':DEFAULTS}
@router.put('/theme')
def save_theme(body:ThemeBody,actor=Depends(require_admin),db:Session=Depends(get_db)):
    lock_data(db)
    record=db.get(PublishedContent,KEY)
    if body.revision!=(record.revision if record else 0):raise HTTPException(409,'Theme changed. Reload before saving.')
    before=record.data['colors'] if record else DEFAULTS
    changed={key:{'previous':before.get(key),'new':value} for key,value in body.colors.items() if before.get(key)!=value}
    if record:record.data={'colors':body.colors};record.revision+=1
    else:record=PublishedContent(key=KEY,revision=1,data={'colors':body.colors});db.add(record)
    db.add(AccessAudit(actor_id=actor.id,action='theme_saved',target_id='theme',detail={'revision':record.revision,'changed_colours':changed}))
    db.commit()
    return {'revision':record.revision,'colors':record.data['colors']}
