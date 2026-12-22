import logging
import secrets
import sqlite3
import string
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl

from auth import UserOut, optional_user, require_user
from auth import router as auth_router
from config import Settings, get_settings
from db import get_db, init_db

ALPHABET = string.ascii_lowercase + string.digits
MAX_CODE_ATTEMPTS = 10

# logger uvicorna, więc wpisy mają ten sam format "INFO: ..." co reszta logów
logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db(get_settings().db_path)
    yield


app = FastAPI(title="Skracacz linków", lifespan=lifespan)
app.include_router(auth_router)


@app.middleware("http")
async def log_duration(request: Request, call_next):
    start = time.perf_counter()
    status = 500  # zostaje, gdy endpoint rzuci nieobsłużony wyjątek
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        # szablon trasy (/r/{code}) zamiast ścieżki, żeby dało się grupować po endpointach
        route = getattr(request.scope.get("route"), "path", "unmatched")
        if route != "/ready":  # healthcheck zaniżałby percentyle
            logger.info(
                "request method=%s route=%s status=%d duration_ms=%.2f",
                request.method,
                route,
                status,
                (time.perf_counter() - start) * 1000,
            )


class LinkIn(BaseModel):
    url: HttpUrl


class LinkOut(BaseModel):
    code: str
    short_url: str
    url: str


class LinkStats(BaseModel):
    code: str
    url: str
    clicks: int


def generate_code(length: int) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(length))


@app.get("/ready")
def ready(db: sqlite3.Connection = Depends(get_db)) -> dict[str, str]:
    try:
        db.execute("SELECT 1 FROM links LIMIT 1")
    except sqlite3.Error as exc:
        raise HTTPException(status_code=503, detail="Baza niedostępna") from exc
    return {"status": "ready"}


@app.post("/links", response_model=LinkOut, status_code=201)
def create_link(
    payload: LinkIn,
    db: sqlite3.Connection = Depends(get_db),
    settings: Settings = Depends(get_settings),
    user: UserOut | None = Depends(optional_user),
) -> LinkOut:
    owner_id = None if user is None else user.id
    url = str(payload.url)
    for _ in range(MAX_CODE_ATTEMPTS):
        code = generate_code(settings.code_length)
        try:
            db.execute(
                "INSERT INTO links (code, url, owner_id) VALUES (?, ?, ?)",
                (code, url, owner_id),
            )
            db.commit()
        except sqlite3.IntegrityError:  # kolizja kodu - losujemy ponownie
            continue
        return LinkOut(code=code, short_url=f"/r/{code}", url=url)
    raise HTTPException(status_code=503, detail="Nie udało się wygenerować kodu")


@app.get("/r/{code}")
def redirect(
    code: str,
    db: sqlite3.Connection = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RedirectResponse:
    row = db.execute(
        "UPDATE links SET clicks = clicks + 1 WHERE code = ? RETURNING url", (code,)
    ).fetchone()
    db.commit()
    if row is None:
        raise HTTPException(status_code=404, detail="Nie ma takiego kodu")
    return RedirectResponse(row["url"], status_code=settings.redirect_status)


@app.get("/links/{code}/stats", response_model=LinkStats)
def stats(code: str, db: sqlite3.Connection = Depends(get_db)) -> LinkStats:
    row = db.execute("SELECT code, url, clicks FROM links WHERE code = ?", (code,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Nie ma takiego kodu")
    return LinkStats(**dict(row))


def reject_change(db: sqlite3.Connection, code: str) -> HTTPException:
    """Powód, dla którego zmiana nie trafiła w żaden wiersz."""
    if db.execute("SELECT 1 FROM links WHERE code = ?", (code,)).fetchone() is None:
        return HTTPException(status_code=404, detail="Nie ma takiego kodu")
    return HTTPException(status_code=403, detail="To nie jest Twój link")


@app.put("/links/{code}", response_model=LinkOut)
def update_link(
    code: str,
    payload: LinkIn,
    db: sqlite3.Connection = Depends(get_db),
    user: UserOut = Depends(require_user),
) -> LinkOut:
    url = str(payload.url)
    row = db.execute(
        "UPDATE links SET url = ? WHERE code = ? AND owner_id = ? RETURNING url",
        (url, code, user.id),
    ).fetchone()
    db.commit()
    if row is None:
        raise reject_change(db, code)
    return LinkOut(code=code, short_url=f"/r/{code}", url=row["url"])


@app.delete("/links/{code}", status_code=204)
def delete_link(
    code: str,
    db: sqlite3.Connection = Depends(get_db),
    user: UserOut = Depends(require_user),
) -> None:
    deleted = db.execute(
        "DELETE FROM links WHERE code = ? AND owner_id = ?", (code, user.id)
    ).rowcount
    db.commit()
    if deleted == 0:
        raise reject_change(db, code)
