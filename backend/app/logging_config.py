"""Structured logging to stdout (App Service ships stdout to Log Analytics / App Insights).

Privacy rules for everything logged here: never a token, never a request body, never raw paths
that can carry employee IDs (log the route template), and users only as a short hash of their
Entra object id.
"""

import contextvars
import hashlib
import json
import logging
import os
import re
import sys
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone

LOGGER_NAME = "calibration"
request_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


class JsonFormatter(logging.Formatter):
    """One JSON object per line so the platform treats each event as one record."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "ts": datetime.fromtimestamp(record.created, timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "event": record.getMessage(),
            "request_id": request_id_var.get(),
            **getattr(record, "fields", {}),
        }
        if record.exc_info:
            entry["stack"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def configure_logging() -> logging.Logger:
    logger = logging.getLogger(LOGGER_NAME)
    if not any(getattr(h, "_calibration", False) for h in logger.handlers):
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(JsonFormatter())
        handler._calibration = True
        logger.addHandler(handler)
    logger.setLevel(os.environ.get("LOG_LEVEL", "INFO").upper())
    logger.propagate = False  # avoid duplicate lines if a host configures the root logger
    return logger


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(f"{LOGGER_NAME}.{name}")


def log_event(logger: logging.Logger, level: int, event: str, exc_info=None, **fields) -> None:
    # Stamp the request id onto the record now, while the request's context is active. Reading the
    # contextvar later (when a handler formats the record, e.g. in tests or a queued handler) would
    # see the reset default "-". Threadpool dependencies still see the var: anyio copies the context.
    logger.log(level, event, exc_info=exc_info, extra={"fields": {"request_id": request_id_var.get(), **fields}})


def hash_oid(oid) -> str | None:
    """Stable, non-reversible handle for correlating one user's events without storing their id."""
    return hashlib.sha256(str(oid).encode()).hexdigest()[:12] if oid else None


def security_event(reason: str, status: int, oid=None) -> None:
    """Auth outcome at WARNING: a reason category and a hashed oid, never the token or claims."""
    log_event(get_logger("security"), logging.WARNING, "auth_denied", reason=reason, status=status,
              oid_hash=hash_oid(oid))


def counts(values: dict) -> dict:
    """Keep only integer values (row counts etc.) from a result dict, so logs hold no content."""
    return {k: v for k, v in values.items() if isinstance(v, int) and not isinstance(v, bool)}


@contextmanager
def import_event(action: str, **counters):
    """Log an import action's start, completion and failure (INFO, counts only)."""
    logger = get_logger("imports")
    log_event(logger, logging.INFO, f"{action}_started", **counters)
    result: dict = {}
    try:
        yield result
    except Exception as exc:
        # Expected rejections (HTTPException) carry only a status; the stack is logged by the
        # request middleware for genuinely unhandled errors.
        log_event(logger, logging.INFO, f"{action}_failed", error_type=type(exc).__name__,
                  status=getattr(exc, "status_code", 500))
        raise
    log_event(logger, logging.INFO, f"{action}_completed", **counts(result))


class RequestLoggingMiddleware:
    """Log method, route template, status and duration; set and return X-Request-ID."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        incoming = dict(scope["headers"]).get(b"x-request-id", b"").decode("latin-1")
        request_id = incoming if _SAFE_REQUEST_ID.match(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 500

        async def send_with_id(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"] = [*message.get("headers", []), (b"x-request-id", request_id.encode())]
            await send(message)

        logger = get_logger("request")
        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            log_event(logger, logging.ERROR, "unhandled_exception", exc_info=True,
                      method=scope["method"], route=route_template(scope))
            raise
        finally:
            log_event(logger, logging.INFO, "request", method=scope["method"], route=route_template(scope),
                      status=status, duration_ms=round((time.perf_counter() - started) * 1000, 1))
            request_id_var.reset(token)


def route_template(scope) -> str:
    """The matched route pattern (e.g. /api/employees/{employee_id}); never the raw path, which can hold IDs."""
    route = scope.get("route")
    if route is not None and getattr(route, "path", None):
        return route.path
    return "/assets/{file}" if scope.get("path", "").startswith("/assets/") else "unmatched"
