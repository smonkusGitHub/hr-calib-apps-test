"""Verify Entra access tokens and resolve administrator-issued app invitations."""

from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .logging_config import security_event
from .models import AppUser

bearer = HTTPBearer(auto_error=False)


@lru_cache(maxsize=8)
def signing_keys(tenant_id: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(
        f"https://login.microsoftonline.com/{tenant_id}/discovery/v2.0/keys",
        timeout=10,
    )


class _Rejected(ValueError):
    """A verification failure with a log-safe reason category (never the token or claim values)."""


def verify_access_token(token: str) -> dict:
    try:
        tenant = str(UUID(settings.entra_tenant_id))
    except ValueError:
        security_event("not_configured", 503)
        raise HTTPException(503, "Microsoft sign-in is not configured")
    if not settings.entra_audience:
        security_event("not_configured", 503)
        raise HTTPException(503, "Microsoft sign-in is not configured")
    oid = None
    reason = "invalid_token"
    try:
        key = signing_keys(tenant).get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=settings.entra_audience,
            issuer=f"https://login.microsoftonline.com/{tenant}/v2.0",
            options={"require": ["exp", "iat", "nbf", "aud", "iss", "tid", "oid"]},
        )
        reason = "invalid_claims"
        oid = claims.get("oid")
        if str(UUID(claims["tid"])) != tenant:
            raise _Rejected("wrong_tenant")
        claims["tid"] = tenant
        claims["oid"] = str(UUID(claims["oid"]))
        # Accept only tokens issued to our own SPA (azp), so a token minted for another
        # app in the tenant that happens to carry this API's audience is refused.
        try:
            azp_ok = str(UUID(claims.get("azp") or "")) == str(UUID(settings.entra_spa_client_id))
        except ValueError:
            azp_ok = False
        if not azp_ok:
            raise _Rejected("wrong_azp")
        # Only delegated user tokens for this API, not Graph or application tokens.
        if "access_as_user" not in claims.get("scp", "").split():
            raise _Rejected("missing_scope")
        return claims
    except (jwt.PyJWTError, ValueError, TypeError, AttributeError) as exc:
        security_event(exc.args[0] if isinstance(exc, _Rejected) else reason, 401, oid)
        raise HTTPException(401, "Invalid Microsoft access token", headers={"WWW-Authenticate": "Bearer"})


def require_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> AppUser:
    if credentials is None:
        security_event("missing_token", 401)
        raise HTTPException(401, "Sign in with Microsoft", headers={"WWW-Authenticate": "Bearer"})
    if settings.prototype_mode:
        from .prototype import resolve_token
        return resolve_token(credentials.credentials, db)
    if credentials.credentials.startswith("prototype."):
        security_event("prototype_token", 401)
        raise HTTPException(401, "Prototype tokens are not accepted by the application")
    claims = verify_access_token(credentials.credentials)
    from .default_access import resolve_account
    user = resolve_account(db, claims["tid"], claims["oid"])
    if user is None or user.role not in {"manager", "hr_partner", "administrator"}:
        security_event("no_app_account", 403, claims["oid"])
        raise HTTPException(403, "An administrator must grant you access")
    return user


def require_admin(user: AppUser = Depends(require_user)) -> AppUser:
    if user.role != "administrator":
        security_event("not_administrator", 403, user.object_id)
        raise HTTPException(403, "Administrator access required")
    return user
