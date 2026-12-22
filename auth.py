"""Konta użytkowników i sesje w ciasteczku."""

import hashlib
import hmac
import secrets
import sqlite3
import time

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from config import Settings, get_settings
from db import get_db

SESSION_COOKIE = "session"
SALT_BYTES = 16

router = APIRouter(prefix="/auth", tags=["auth"])


class Credentials(BaseModel):
    username: str = Field(pattern=r"^[a-z0-9_.-]{3,32}$")
    password: str = Field(min_length=8, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(SALT_BYTES)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


# Dla nieznanego loginu też liczymy scrypt, żeby czas odpowiedzi nie zdradzał, czy konto istnieje.
DUMMY_HASH = hash_password(secrets.token_hex())


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def optional_user(
    session: str | None = Cookie(default=None),
    db: sqlite3.Connection = Depends(get_db),
) -> UserOut | None:
    if session is None:
        return None
    row = db.execute(
        "SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id "
        "WHERE sessions.token_hash = ? AND sessions.expires_at > ?",
        (_token_hash(session), int(time.time())),
    ).fetchone()
    return None if row is None else UserOut(**dict(row))


def require_user(user: UserOut | None = Depends(optional_user)) -> UserOut:
    if user is None:
        raise HTTPException(status_code=401, detail="Zaloguj się")
    return user


def _start_session(
    response: Response, db: sqlite3.Connection, settings: Settings, user_id: int
) -> None:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
    db.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        (_token_hash(token), user_id, now + settings.session_ttl_seconds),
    )
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        samesite="strict",
        secure=settings.cookie_secure,
    )


@router.post("/register", response_model=UserOut, status_code=201)
def register(
    payload: Credentials,
    response: Response,
    db: sqlite3.Connection = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserOut:
    try:
        user_id = db.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)",
            (payload.username, hash_password(payload.password)),
        ).lastrowid
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="Ten login jest zajęty") from exc
    _start_session(response, db, settings, user_id)
    return UserOut(id=user_id, username=payload.username)


@router.post("/login", response_model=UserOut)
def login(
    payload: Credentials,
    response: Response,
    db: sqlite3.Connection = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserOut:
    row = db.execute(
        "SELECT id, password_hash FROM users WHERE username = ?", (payload.username,)
    ).fetchone()
    valid = verify_password(payload.password, row["password_hash"] if row else DUMMY_HASH)
    if row is None or not valid:
        raise HTTPException(status_code=401, detail="Błędny login lub hasło")
    _start_session(response, db, settings, row["id"])
    return UserOut(id=row["id"], username=payload.username)


@router.post("/logout", status_code=204)
def logout(
    response: Response,
    session: str | None = Cookie(default=None),
    db: sqlite3.Connection = Depends(get_db),
) -> None:
    if session is not None:
        db.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(session),))
        db.commit()
    response.delete_cookie(SESSION_COOKIE)


@router.get("/me", response_model=UserOut)
def me(user: UserOut = Depends(require_user)) -> UserOut:
    return user
