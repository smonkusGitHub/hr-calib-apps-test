"""Published informational content. Write access is enforced on the server."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session
from ..auth import require_admin, require_user
from ..database import get_db
from ..models import PublishedContent, AccessAudit

router = APIRouter(prefix="/api/content")


class Block(BaseModel):
    kind: Literal["heading", "paragraph", "image", "callout"]
    text: str = Field(default="", max_length=15000)
    image: str = Field(default="", max_length=7000000)

    @model_validator(mode="after")
    def safe_image(self):
        import base64
        if self.image:
            import re
            if re.fullmatch(r"/assets/[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|gif)", self.image):
                return self
            prefix, _, encoded = self.image.partition(",")
            formats = {"data:image/png;base64": b"\x89PNG\r\n\x1a\n", "data:image/jpeg;base64": b"\xff\xd8\xff", "data:image/webp;base64": b"RIFF", "data:image/gif;base64": b"GIF8"}
            if prefix not in formats:
                raise ValueError("Upload a PNG, JPEG, WebP or GIF image")
            try:
                data = base64.b64decode(encoded, validate=True)
            except ValueError:
                raise ValueError("Invalid image")
            if not data.startswith(formats[prefix]):
                raise ValueError("Invalid image format")
            if len(data) > 5_000_000:
                raise ValueError("Choose an image up to 5 MB")
            if prefix == "data:image/webp;base64" and data[8:12] != b"WEBP" or prefix == "data:image/gif;base64" and data[:6] not in (b"GIF87a", b"GIF89a"):
                raise ValueError("Invalid image format")
        return self


def validate_page(page):
    """Only the registered web parts and their bounded layout slots are persisted."""
    if page is None:
        return page
    if not isinstance(page, dict) or set(page) - {"root", "content", "zones"} or page.get("zones"):
        raise ValueError("Invalid page layout")
    ids = set()
    count = 0
    allowed = {
        "DefinitionMatrix": {"ratings", "headings"},
        "RatingDefinition": {"rating", "label", "definition", "practice", "values", "team", "leadership", "performance"},
        "Heading": {"text", "level", "align"}, "Text": {"body"}, "Image": {"image", "caption", "width", "align", "height", "fit"},
        "Illustration": {"variant", "width", "align"},
        "Callout": {"title", "body", "tone"}, "Columns": {"left", "right", "ratio"},
        "Section": {"content", "tone"}, "Divider": {"label"}, "Spacer": {"height"},
        "Button": {"label", "url"}, "Accordion": {"title", "body"}, "Table": {"rows"},
    }
    choices = {"rating": {"1", "2", "3", "4", "5"}, "level": {"h2", "h3", "h4"}, "align": {"left", "center", "right"}, "ratio": {"equal", "wide-left", "wide-right"}, "fit": {"contain", "cover"}, "variant": {"collaboration", "kanban", "drawer", "filters", "groups", "curve", "dashboard"}}
    def nodes(items, depth=0):
        nonlocal count
        if not isinstance(items, list) or depth > 6:
            raise ValueError("Page layouts can nest up to six levels")
        for item in items:
            count += 1
            if count > 200 or not isinstance(item, dict) or set(item) - {"type", "props", "readOnly"}:
                raise ValueError("A page can contain up to 200 web parts")
            kind, props = item.get("type"), item.get("props")
            if kind not in allowed or not isinstance(props, dict) or set(props) - allowed[kind] - {"id"}:
                raise ValueError("Unknown web part or property")
            identity = props.get("id")
            if not isinstance(identity, str) or not identity or len(identity) > 150 or identity in ids:
                raise ValueError("Web parts need unique identifiers")
            ids.add(identity)
            for key, value in props.items():
                if kind == "Columns" and key in {"left", "right"} or kind == "Section" and key == "content":
                    nodes(value, depth + 1)
                elif key == "height":
                    low, high = (0, 1200) if kind == "Image" else (8, 120)
                    if type(value) not in {int, float} or not low <= value <= high:
                        raise ValueError("Invalid height")
                elif key == "width":
                    if type(value) not in {int, float} or not 10 <= value <= 100:
                        raise ValueError("Image width must be between 10 and 100 percent")
                elif kind == "DefinitionMatrix" and key == "headings":
                    if not isinstance(value, dict) or set(value) - {"title", "definition", "practice", "values", "team", "leadership", "performance"} or any(not isinstance(v, str) or len(v) > 80 for v in value.values()):
                        raise ValueError("Invalid guidance headings")
                elif kind == "DefinitionMatrix" and key == "ratings":
                    if not isinstance(value, list) or len(value) > 5:
                        raise ValueError("Use up to five rating columns")
                    for index, rating in enumerate(value):
                        validate_page({"content": [{"type": "RatingDefinition", "props": {**rating, "id": f"matrix-{index}"}}]})
                elif key == "rows":
                    if not isinstance(value, list) or len(value) > 50 or any(not isinstance(r, dict) or set(r) != {"cells"} or not isinstance(r["cells"], str) or len(r["cells"]) > 15000 for r in value):
                        raise ValueError("Invalid table rows")
                elif not isinstance(value, str) or len(value) > (7000000 if key == "image" else 30000 if key == "body" else 15000):
                    raise ValueError("Invalid web part content")
                elif key in choices and value not in choices[key]:
                    raise ValueError("Invalid web part layout choice")
                elif key == "tone" and value not in ({"info", "success", "warning"} if kind == "Callout" else {"plain", "soft"}):
                    raise ValueError("Invalid web part colour")
                elif key == "image":
                    Block(kind="image", image=value)
                elif key == "url" and not (value.startswith("https://") or value.startswith("#")):
                    raise ValueError("Use an HTTPS link or page anchor")
    nodes(page.get("content", []))
    # Root is a fixed application frame, not arbitrary executable or user HTML.
    if page.get("root") not in (None, {}, {"props": {}}, {"props": {"id": "root"}}):
        raise ValueError("Invalid page root")
    return page


class Tab(BaseModel):
    id: str = Field(min_length=1, max_length=60, pattern=r"^[a-zA-Z0-9_-]+$")
    label: str = Field(min_length=1, max_length=80)
    blocks: list[Block] = Field(default_factory=list, max_length=60)
    page: dict | None = None

    @model_validator(mode="after")
    def bounded_page(self):
        validate_page(self.page)
        return self


class Definition(BaseModel):
    v: int = Field(ge=1, le=5)
    label: str = Field(min_length=1, max_length=80)
    def_text: str = Field(max_length=3000)
    practice: str = Field(max_length=3000)
    values: str = Field(default="", max_length=3000)
    team: str = Field(default="", max_length=3000)
    leadership: str = Field(default="", max_length=3000)
    performance: str = Field(default="", max_length=3000)


class ContentBody(BaseModel):
    revision: int = Field(ge=0)
    tabs: list[Tab] = Field(default_factory=list, max_length=20)
    definitions: list[Definition] = Field(default_factory=list, max_length=5)


@router.get("/{key}")
def read_content(key: Literal["about", "definitions"], actor=Depends(require_user), db: Session = Depends(get_db)):
    record = db.get(PublishedContent, key)
    return {"revision": record.revision, **record.data} if record else {"revision": 0, "tabs": [], "definitions": []}


@router.put("/{key}")
def publish_content(key: Literal["about", "definitions"], body: ContentBody, actor=Depends(require_admin), db: Session = Depends(get_db)):
    from ..import_service import lock_data
    lock_data(db)
    record = db.get(PublishedContent, key)
    if body.revision != (record.revision if record else 0):
        raise HTTPException(409, "Content changed. Reload before publishing your changes.")
    if key == "definitions":
        definitions = {d.v: d for d in body.definitions}
        seen = set()
        def collect(items):
            for item in items:
                props = item["props"]
                if item["type"] == "DefinitionMatrix":
                    collect([{"type": "RatingDefinition", "props": rating} for rating in props.get("ratings", [])])
                if item["type"] == "RatingDefinition":
                    try:
                        rating = int(props.get("rating", "0"))
                        if rating in seen:
                            raise ValueError("Use one definition part per rating")
                        seen.add(rating)
                        definitions[rating] = Definition(v=rating, label=props.get("label", ""),
                            def_text=props.get("definition", ""), practice=props.get("practice", ""),
                            **{k: props.get(k, "") for k in ("values", "team", "leadership", "performance")})
                    except ValueError as exc:
                        raise HTTPException(422, str(exc))
                if item["type"] == "Columns":
                    collect(props.get("left", []))
                    collect(props.get("right", []))
                elif item["type"] == "Section":
                    collect(props.get("content", []))
        for tab in body.tabs:
            collect((tab.page or {}).get("content", []))
        body.definitions = [definitions[v] for v in sorted(definitions)]
    if len({t.id for t in body.tabs}) != len(body.tabs) or (key == "definitions" and sorted(d.v for d in body.definitions) != [1, 2, 3, 4, 5]):
        raise HTTPException(422, "Use unique tab IDs and one definition for each rating")
    data = body.model_dump(exclude={"revision"})
    if record:
        record.data = data
        record.revision += 1
    else:
        record = PublishedContent(key=key, data=data, revision=1)
        db.add(record)
    db.add(AccessAudit(actor_id=actor.id, action="content_published", target_id=key, detail={"revision": record.revision}))
    db.commit()
    return {"revision": record.revision, **record.data}
