import re
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    InMemoryRateLimiter,
    add_auth_session,
    authenticate_user,
    clear_session_cookie,
    hash_password,
    invalidate_auth_session,
    read_session_token,
    require_authenticated_user,
    require_same_origin_mutation,
    set_session_cookie,
    UserIdentity,
)
from app.database import User, UserBudgetSettings, get_db


router = APIRouter(prefix="/api/auth")
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
LOGIN_RATE_LIMITER = InMemoryRateLimiter(limit=5, window_seconds=15 * 60)
REGISTRATION_RATE_LIMITER = InMemoryRateLimiter(limit=10, window_seconds=60 * 60)


def _rate_limit_response(
    request: Request,
    limiter: InMemoryRateLimiter,
) -> Optional[JSONResponse]:
    client = request.client
    key = client.host if client is not None else "unknown"
    retry_after = limiter.retry_after(key)
    if retry_after is None:
        return None
    return JSONResponse(
        status_code=429,
        content={"error": "Too many attempts. Please try again later."},
        headers={"Retry-After": str(retry_after)},
    )


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"error": message})


def _timestamp_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00", "Z"
    )


def _utf16_length(value: str) -> int:
    return len(value.encode("utf-16-le", errors="surrogatepass")) // 2


@router.post("/register", dependencies=[Depends(require_same_origin_mutation)])
def register(
    request: Request,
    payload: Any = Body(default=None),
    db: Session = Depends(get_db),
) -> Response:
    limit_error = _rate_limit_response(request, REGISTRATION_RATE_LIMITER)
    if limit_error is not None:
        return limit_error

    body = payload if isinstance(payload, dict) else {}
    name = body.get("name")
    email = body.get("email")
    password = body.get("password")
    if not isinstance(name, str) or not 2 <= _utf16_length(name.strip()) <= 100:
        return _error(400, "Enter a name between 2 and 100 characters.")
    if (
        not isinstance(email, str)
        or _utf16_length(email) > 254
        or not EMAIL_PATTERN.fullmatch(email.strip())
    ):
        return _error(400, "Enter a valid email address.")
    if not isinstance(password, str):
        return _error(
            400,
            "Password must be at least 12 characters and no more than 72 UTF-8 bytes.",
        )
    try:
        password_length = _utf16_length(password)
        password_bytes = password.encode("utf-8")
    except UnicodeEncodeError:
        password_length = 0
        password_bytes = b""
    if password_length < 12 or len(password_bytes) > 72:
        return _error(
            400,
            "Password must be at least 12 characters and no more than 72 UTF-8 bytes.",
        )

    normalized_email = email.strip().lower()
    try:
        existing_user = db.execute(
            select(User.id).where(User.email == normalized_email)
        ).scalar_one_or_none()
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not create your account. Please try again.")
    if existing_user is not None:
        return _error(409, "An account with this email already exists.")

    now = _timestamp_now()
    user = User(
        name=name.strip(),
        email=normalized_email,
        password_hash=hash_password(password),
        created_at=now,
    )
    try:
        db.add(user)
        db.flush()
        db.add(
            UserBudgetSettings(
                user_id=user.id,
                monthly_budget=420,
                household_size=2,
                updated_at=now,
            )
        )
        token = add_auth_session(db, user.id)
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if "UNIQUE constraint failed: users.email" in str(error.orig):
            return _error(409, "An account with this email already exists.")
        return _error(500, "Could not create your account. Please try again.")
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not create your account. Please try again.")

    response = JSONResponse(
        status_code=201,
        content={
            "user": {
                "id": user.id,
                "name": user.name,
                "email": user.email,
            }
        },
        headers={"Cache-Control": "no-store"},
    )
    set_session_cookie(response, token)
    return response


@router.post("/login", dependencies=[Depends(require_same_origin_mutation)])
def login(
    request: Request,
    payload: Any = Body(default=None),
    db: Session = Depends(get_db),
) -> Response:
    limit_error = _rate_limit_response(request, LOGIN_RATE_LIMITER)
    if limit_error is not None:
        return limit_error

    body = payload if isinstance(payload, dict) else {}
    email = body.get("email")
    password = body.get("password")
    if (
        not isinstance(email, str)
        or _utf16_length(email) > 254
        or not EMAIL_PATTERN.fullmatch(email.strip())
        or not isinstance(password, str)
        or not password
    ):
        return _error(400, "Enter a valid email and password.")
    try:
        password_bytes = password.encode("utf-8")
    except UnicodeEncodeError:
        return _error(400, "Enter a valid email and password.")
    if len(password_bytes) > 72:
        return _error(400, "Enter a valid email and password.")

    try:
        user = authenticate_user(db, email.strip().lower(), password)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not sign you in. Please try again.")
    if user is None:
        return _error(401, "Email or password is incorrect.")
    try:
        token = add_auth_session(db, user.id)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not sign you in. Please try again.")

    response = JSONResponse(
        content={"user": asdict(user)},
        headers={"Cache-Control": "no-store"},
    )
    set_session_cookie(response, token)
    return response


@router.get("/me")
def get_me(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return {"user": asdict(user)}


@router.post("/logout", dependencies=[Depends(require_same_origin_mutation)])
def logout(
    request: Request,
    db: Session = Depends(get_db),
) -> Response:
    token = read_session_token(request.headers.get("cookie"))
    try:
        if invalidate_auth_session(db, token):
            db.commit()
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not sign you out. Please try again.")

    response = JSONResponse(
        content={"logged_out": True},
        headers={"Cache-Control": "no-store"},
    )
    clear_session_cookie(response)
    return response
