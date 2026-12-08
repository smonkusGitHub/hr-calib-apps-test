import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .database import Base, engine, SessionLocal
from .auth import require_user
from .access import visible_employee_ids
from .routers.access import router as access_router
from fastapi import Depends, HTTPException
from .database import get_db
from .models import AppUser
from sqlalchemy.orm import Session
from .routers import router
from .seed import seed_if_empty
from .schemas import HealthOut
from .security_headers import SecurityHeadersMiddleware
from .logging_config import RequestLoggingMiddleware, configure_logging

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"

# Without explicit headers browsers cache index.html heuristically, separately per URL (/,
# /login/callback, /logout), so signing out and back in could load a previous release.
SPA_ENTRY_CACHE = "no-cache"
HASHED_ASSET_CACHE = "public, max-age=31536000, immutable"
HASHED_ASSET = re.compile(r"-[A-Za-z0-9_-]{8,}\.(?:js|css)$")


class BuildAssets(StaticFiles):
    """Vite's content-hashed files never change, so cache them; revalidate anything else."""

    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        name = Path(full_path).name
        response.headers["Cache-Control"] = HASHED_ASSET_CACHE if HASHED_ASSET.search(name) else SPA_ENTRY_CACHE
        return response


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Schema upgrades are explicit: run `alembic upgrade head` before startup.
    if settings.prototype_mode:
        from .prototype import seed_prototype
        with SessionLocal() as db:
            seed_prototype(db)
    elif settings.seed_demo_data:
        db = SessionLocal()
        try:
            seed_if_empty(db)
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    if settings.prototype_mode:
        from .prototype import validate_mode
        validate_mode()
    # Company mode does not publish the API map (/docs, /redoc, /openapi.json).
    docs = ({"docs_url": None, "redoc_url": None, "openapi_url": None}
            if settings.deployment_profile == "company_azure" else {})
    app = FastAPI(title="CalibrationApp API", version="0.1.0", lifespan=lifespan, **docs)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.deployment_profile == "company_azure")
    app.include_router(router)
    app.include_router(access_router)
    from .routers.imports import router as imports_router
    app.include_router(imports_router)
    from .routers.data import router as data_router
    app.include_router(data_router)
    from .routers.content import router as content_router
    app.include_router(content_router)
    from .routers.category_bands import router as category_bands_router
    app.include_router(category_bands_router)
    from .routers.theme import router as theme_router
    app.include_router(theme_router)
    from .routers.prototype import router as prototype_router
    app.include_router(prototype_router)
    from .routers.activity import router as activity_router
    app.include_router(activity_router)

    @app.get("/api/auth/config")
    def auth_config():
        if settings.prototype_mode:
            return {"mode": "synthetic_prototype", "identity": "simulated", "infrastructure": settings.prototype_hosting}
        if not all([settings.entra_tenant_id, settings.entra_audience,
                    settings.entra_spa_client_id, settings.entra_api_scope]):
            raise HTTPException(503, "Microsoft sign-in is awaiting organisation configuration")
        return {"tenant_id": settings.entra_tenant_id, "client_id": settings.entra_spa_client_id,
                "scope": settings.entra_api_scope, "idle_timeout_minutes": settings.idle_timeout_minutes}

    @app.middleware("http")
    async def private_api_responses(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
            vary = [value.strip() for value in response.headers.get("Vary", "").split(",") if value.strip()]
            if "authorization" not in {value.lower() for value in vary}:
                vary.append("Authorization")
            response.headers["Vary"] = ", ".join(vary)
        return response

    # Must stay below every other add_middleware/@app.middleware: the last one added is outermost,
    # so request logging wraps (and times) all of them.
    configure_logging()
    app.add_middleware(RequestLoggingMiddleware)

    @app.get("/api/health", response_model=HealthOut)
    def health(session_id: str | None = None, user: AppUser = Depends(require_user),
               db: Session = Depends(get_db)) -> dict:
        count = len(visible_employee_ids(db, user, session_id))
        return {
            "status": "ok",
            "database": "postgres" if "postgresql" in settings.sqlalchemy_url else "sqlite",
            "employee_count": count,
        }

    @app.get("/healthz", include_in_schema=False)
    def liveness():
        return {"status": "ok"}

    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", BuildAssets(directory=assets_dir), name="assets")

    # Entra returns the browser to /login/callback and /logout (SSO guide); the SPA handles both.
    # Exact paths only: a catch-all here would swallow /api 404s and /healthz.
    @app.get("/", include_in_schema=False)
    @app.get("/login/callback", include_in_schema=False)
    @app.get("/logout", include_in_schema=False)
    def spa_index():
        index = FRONTEND_DIST / "index.html"
        if index.is_file():
            # Revalidate every time: a stale index.html points at a previous release's bundle.
            return FileResponse(index, headers={"Cache-Control": SPA_ENTRY_CACHE})
        return HTMLResponse(
            "<p>Frontend is not built yet. From the repo root run "
            "<code>cd frontend && npm install && npm run build</code>, then restart the API.</p>",
            status_code=503,
        )

    return app


app = create_app()
