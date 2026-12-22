import sqlite3
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from config import get_settings
from main import app

ALA = {"username": "ala", "password": "tajne-haslo"}
OLA = {"username": "ola", "password": "inne-haslo"}
NEW_URL = {"url": "https://example.com/nowy"}


def create(client):
    return client.post("/links", json={"url": "https://example.com/"}).json()["code"]


def test_register_sets_protected_cookie(client):
    r = client.post("/auth/register", json=ALA)
    assert r.status_code == 201
    assert r.json()["username"] == "ala"
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/auth/me").json()["username"] == "ala"


def test_password_and_token_are_not_stored_in_plain_text(client, db_path):
    client.post("/auth/register", json=ALA)
    with closing(sqlite3.connect(db_path)) as conn:
        stored = conn.execute("SELECT password_hash FROM users").fetchone()[0]
        token_hash = conn.execute("SELECT token_hash FROM sessions").fetchone()[0]
    assert ALA["password"] not in stored
    assert token_hash != client.cookies["session"]


def test_duplicate_username_returns_409(client):
    client.post("/auth/register", json=ALA)
    assert client.post("/auth/register", json=ALA).status_code == 409


@pytest.mark.parametrize(
    "payload",
    [{"username": "a", "password": "tajne-haslo"}, {"username": "ala", "password": "krotkie"}],
)
def test_weak_credentials_return_422(client, payload):
    assert client.post("/auth/register", json=payload).status_code == 422


def test_login_and_logout(client):
    client.post("/auth/register", json=ALA)
    token = client.cookies["session"]
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/auth/me").status_code == 401
    client.cookies.set("session", token)  # stary token po wylogowaniu nie działa
    assert client.get("/auth/me").status_code == 401
    client.cookies.clear()
    assert client.post("/auth/logout").status_code == 204
    assert client.post("/auth/login", json=ALA).status_code == 200
    assert client.get("/auth/me").status_code == 200


@pytest.mark.parametrize(
    "payload", [{**ALA, "password": "zle-haslo-1"}, {**ALA, "username": "nikt"}]
)
def test_bad_login_returns_401(client, payload):
    client.post("/auth/register", json=ALA)
    client.cookies.clear()
    r = client.post("/auth/login", json=payload)
    assert r.status_code == 401
    assert "set-cookie" not in r.headers


def test_expired_session_is_rejected(client, db_path):
    client.post("/auth/register", json=ALA)
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute("UPDATE sessions SET expires_at = 0")
        conn.commit()
    assert client.get("/auth/me").status_code == 401


def test_anonymous_cannot_change_or_delete(client):
    code = create(client)
    assert client.put(f"/links/{code}", json=NEW_URL).status_code == 401
    assert client.delete(f"/links/{code}").status_code == 401
    assert client.get(f"/links/{code}/stats").json()["url"] == "https://example.com/"


@pytest.mark.parametrize("owner", [ALA, None])
def test_only_owner_can_change_or_delete(client, owner):
    if owner:
        client.post("/auth/register", json=owner)
    code = create(client)
    client.post("/auth/register", json=OLA)
    assert client.put(f"/links/{code}", json=NEW_URL).status_code == 403
    assert client.delete(f"/links/{code}").status_code == 403
    assert client.get(f"/links/{code}/stats").json()["url"] == "https://example.com/"


def test_old_database_is_migrated(db_path):
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute(
            "CREATE TABLE links (code TEXT PRIMARY KEY, url TEXT NOT NULL, "
            "clicks INTEGER NOT NULL DEFAULT 0, "
            "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        )
        conn.execute("INSERT INTO links (code, url) VALUES ('stary', 'https://example.com/')")
        conn.commit()
    for _ in range(2):  # drugi start nie migruje ponownie
        with TestClient(app) as client:
            assert client.get("/links/stary/stats").status_code == 200
    with closing(sqlite3.connect(db_path)) as conn:
        assert conn.execute("SELECT owner_id FROM links").fetchone() == (None,)
    get_settings.cache_clear()
