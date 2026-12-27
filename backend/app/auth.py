import os
import re
import secrets
import threading
import time
from math import ceil
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
from typing import Optional
from urllib.parse import urlsplit

import bcrypt
from fastapi import Depends, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.database import AuthSession, User, get_db


SESSION_COOKIE_NAME = "freshsense_session"
SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
PASSWORD_HASH_COST = 12
SESSION_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(
    secrets.token_bytes(32).hex().encode("ascii"),
    bcrypt.gensalt(rounds=PASSWORD_HASH_COST),
).decode("ascii")


class AuthenticationRequiredError(Exception):
    pass


class SameOriginMutationError(Exception):
    pass


@dataclass(frozen=True)
class UserIdentity:
    id: int
    name: str
    email: str


@dataclass
class _RateLimitEntry:
    count: int
    reset_at: float


class InMemoryRateLimiter:
    def __init__(self, limit: int, window_seconds: int) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self._attempts: dict[str, _RateLimitEntry] = {}
        self._lock = threading.Lock()

    def retry_after(self, key: str) -> Optional[int]:
        now = time.monotonic()
        with self._lock:
            entry = self._attempts.get(key)
            if entry is None or entry.reset_at <= now:
                self._attempts[key] = _RateLimitEntry(
                    count=1,
                    reset_at=now + self.window_seconds,
                )
                return None
            if entry.count >= self.limit:
                return max(1, ceil(entry.reset_at - now))
            entry.count += 1
            if len(self._attempts) > 5000:
                self._attempts = {
                    attempt_key: attempt
                    for attempt_key, attempt in self._attempts.items()
                    if attempt.reset_at > now
                }
            return None


def verify_password(password: str, password_hash: str) -> bool:
    try:
        password_bytes = password.encode("utf-8")
        if len(password_bytes) > 72:
            return False
        return bcrypt.checkpw(password_bytes, password_hash.encode("ascii"))
    except (UnicodeEncodeError, ValueError, TypeError):
        return False


def hash_password(password: str) -> str:
    return bcrypt.hashpw(
        password.encode("utf-8"),
        bcrypt.gensalt(rounds=PASSWORD_HASH_COST),
    ).decode("ascii")


def authenticate_user(db: Session, email: str, password: str) -> Optional[UserIdentity]:
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    password_hash = user.password_hash if user is not None else _DUMMY_PASSWORD_HASH
    password_matches = verify_password(password, password_hash)
    if user is None or not password_matches:
        return None
    return UserIdentity(id=user.id, name=user.name, email=user.email)


def read_session_token(cookie_header: Optional[str]) -> Optional[str]:
    cookie_prefix = f"{SESSION_COOKIE_NAME}="
    for part in (cookie_header or "").split(";"):
        cookie = part.strip()
        if not cookie.startswith(cookie_prefix):
            continue
        token = cookie[len(cookie_prefix) :]
        return token if SESSION_TOKEN_PATTERN.fullmatch(token) else None
    return None


def _url_origin(value: str, *, origin_header: bool = False) -> Optional[str]:
    try:
        parsed = urlsplit(value)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError:
        return None
    scheme = parsed.scheme.lower()
    if (
        scheme not in {"http", "https"}
        or not hostname
        or (
            origin_header
            and (parsed.path or parsed.query or parsed.fragment or parsed.username)
        )
    ):
        return None
    hostname = hostname.lower()
    formatted_host = f"[{hostname}]" if ":" in hostname else hostname
    default_port = 80 if scheme == "http" else 443
    port_suffix = f":{port}" if port is not None and port != default_port else ""
    return f"{scheme}://{formatted_host}{port_suffix}"


def require_same_origin_mutation(request: Request) -> None:
    if request.method in {"GET", "HEAD", "OPTIONS"}:
        return

    request_origin = request.headers.get("origin")
    configured_url = os.getenv("APP_URL")
    expected_origin = _url_origin(configured_url) if configured_url else None
    if expected_origin is None:
        host = request.headers.get("host")
        if host:
            expected_origin = _url_origin(f"{request.url.scheme}://{host}")

    if not request_origin or _url_origin(request_origin, origin_header=True) != expected_origin:
        raise SameOriginMutationError


def hash_session_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


def add_auth_session(db: Session, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    created_at = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= created_at))
    expires_at = (now.timestamp() + SESSION_TTL_SECONDS)
    expiration = datetime.fromtimestamp(expires_at, timezone.utc).isoformat(
        timespec="milliseconds"
    ).replace("+00:00", "Z")
    db.add(
        AuthSession(
            token_hash=hash_session_token(token),
            user_id=user_id,
            created_at=created_at,
            expires_at=expiration,
        )
    )
    return token


def invalidate_auth_session(db: Session, token: Optional[str]) -> bool:
    if token is None or not SESSION_TOKEN_PATTERN.fullmatch(token):
        return False
    session = db.get(AuthSession, hash_session_token(token))
    if session is None:
        return False
    db.delete(session)
    return True


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        path="/",
        httponly=True,
        secure=os.getenv("NODE_ENV") == "production",
        samesite="lax",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=os.getenv("NODE_ENV") == "production",
        samesite="lax",
    )


def find_user_by_session_token(db: Session, token: Optional[str]) -> Optional[UserIdentity]:
    if token is None or not SESSION_TOKEN_PATTERN.fullmatch(token):
        return None

    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    row = db.execute(
        select(User.id, User.name, User.email)
        .join(AuthSession, AuthSession.user_id == User.id)
        .where(
            AuthSession.token_hash == hash_session_token(token),
            AuthSession.expires_at > now,
        )
    ).one_or_none()
    if row is None:
        return None
    return UserIdentity(id=row.id, name=row.name, email=row.email)


def require_authenticated_user(
    request: Request,
    db: Session = Depends(get_db),
) -> UserIdentity:
    token = read_session_token(request.headers.get("cookie"))
    user = find_user_by_session_token(db, token)
    if user is None:
        request.state.clear_session_cookie = token is not None
        raise AuthenticationRequiredError
    return user
