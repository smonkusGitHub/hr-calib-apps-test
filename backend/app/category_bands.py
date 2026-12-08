"""Shared, configurable demographic groupings. Source ages and tenure are unchanged."""
from .models import PublishedContent

KEY = "category_bands"
DEFAULTS = {
    "age": [{"label":"Under 25", "upper":25}, {"label":"25–34", "upper":35}, {"label":"35–44", "upper":45}, {"label":"45–54", "upper":55}, {"label":"55–64", "upper":65}, {"label":"65 and over", "upper":None}],
    "tenure": [{"label":"Under 2 years", "upper":2}, {"label":"2 to 5 years", "upper":5}, {"label":"5 to 8 years", "upper":8}, {"label":"8 years or more", "upper":None}],
}

def read_bands(db):
    record = db.get(PublishedContent, KEY)
    return {"revision":record.revision, **record.data} if record else {"revision":0, **DEFAULTS}

def band_label(value, bands):
    if value is None or value < 0:
        return "Not supplied"
    return next(b["label"] for b in bands if b["upper"] is None or value < b["upper"])
