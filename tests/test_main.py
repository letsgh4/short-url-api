import logging
import sqlite3
from contextlib import closing

import pytest

import main


def test_create_and_redirect(client):
    r = client.post("/links", json={"url": "https://example.com/dluga/sciezka"})
    assert r.status_code == 201
    code = r.json()["code"]
    assert len(code) == 4

    r = client.get(f"/r/{code}", follow_redirects=False)
    assert r.status_code == 307
    assert r.headers["location"] == "https://example.com/dluga/sciezka"


def test_unknown_code_returns_404(client):
    assert client.get("/r/nope", follow_redirects=False).status_code == 404
    assert client.get("/links/nope/stats").status_code == 404


def test_invalid_url_returns_422(client):
    assert client.post("/links", json={"url": "to nie jest url"}).status_code == 422


def test_click_counter(client):
    code = client.post("/links", json={"url": "https://example.com"}).json()["code"]
    assert client.get(f"/links/{code}/stats").json()["clicks"] == 0
    client.get(f"/r/{code}", follow_redirects=False)
    client.get(f"/r/{code}", follow_redirects=False)
    assert client.get(f"/links/{code}/stats").json()["clicks"] == 2


def test_link_is_persisted_in_sqlite(client, db_path):
    code = client.post("/links", json={"url": "https://example.com/"}).json()["code"]
    with closing(sqlite3.connect(db_path)) as conn:
        row = conn.execute("SELECT url, clicks FROM links WHERE code = ?", (code,)).fetchone()
    assert row == ("https://example.com/", 0)


def test_code_collision_is_retried(client, monkeypatch):
    codes = iter(["aaaa", "aaaa", "bbbb"])
    monkeypatch.setattr(main, "generate_code", lambda length: next(codes))
    first = client.post("/links", json={"url": "https://example.com/1"}).json()["code"]
    second = client.post("/links", json={"url": "https://example.com/2"}).json()["code"]
    assert (first, second) == ("aaaa", "bbbb")


def test_gives_up_after_too_many_collisions(client, monkeypatch):
    monkeypatch.setattr(main, "generate_code", lambda length: "zzzz")
    assert client.post("/links", json={"url": "https://example.com/1"}).status_code == 201
    assert client.post("/links", json={"url": "https://example.com/2"}).status_code == 503


def test_ready(client):
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json() == {"status": "ready"}


def test_ready_returns_503_without_table(client, db_path):
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute("DROP TABLE links")
        conn.commit()
    assert client.get("/ready").status_code == 503


def test_request_duration_is_logged(client, caplog):
    with caplog.at_level(logging.INFO, logger="uvicorn.error"):
        client.get("/links/nope/stats")
        client.get("/nie/ma")
        client.get("/ready")
    messages = [m for m in caplog.messages if m.startswith("request ")]
    assert len(messages) == 2
    assert "method=GET route=/links/{code}/stats status=404 duration_ms=" in messages[0]
    assert "route=unmatched status=404" in messages[1]


def test_duration_is_logged_for_unhandled_error(client, monkeypatch, caplog):
    def boom(length):
        raise RuntimeError("boom")

    monkeypatch.setattr(main, "generate_code", boom)
    with caplog.at_level(logging.INFO, logger="uvicorn.error"), pytest.raises(RuntimeError):
        client.post("/links", json={"url": "https://example.com"})
    assert any("route=/links status=500" in m for m in caplog.messages)


@pytest.mark.usefixtures("logged_in")
def test_delete_link(client):
    code = client.post("/links", json={"url": "https://example.com/1"}).json()["code"]
    other = client.post("/links", json={"url": "https://example.com/2"}).json()["code"]

    r = client.delete(f"/links/{code}")
    assert r.status_code == 204
    assert r.content == b""

    assert client.get(f"/r/{code}", follow_redirects=False).status_code == 404
    assert client.get(f"/links/{code}/stats").status_code == 404
    assert client.get(f"/links/{other}/stats").status_code == 200
    assert client.delete(f"/links/{code}").status_code == 404


@pytest.mark.usefixtures("logged_in")
def test_delete_existing_link_returns_204_with_empty_body(client):
    code = client.post("/links", json={"url": "https://example.com/usun"}).json()["code"]

    r = client.delete(f"/links/{code}")

    assert r.status_code == 204
    assert r.content == b""
    assert "content-length" not in r.headers or r.headers["content-length"] == "0"


@pytest.mark.usefixtures("logged_in")
def test_redirect_after_delete_returns_404(client):
    code = client.post("/links", json={"url": "https://example.com/po-usunieciu"}).json()["code"]
    assert client.delete(f"/links/{code}").status_code == 204

    r = client.get(f"/r/{code}", follow_redirects=False)

    assert r.status_code == 404
    assert r.json() == {"detail": "Nie ma takiego kodu"}
    assert "location" not in r.headers


@pytest.mark.usefixtures("logged_in")
def test_stats_after_delete_returns_404(client):
    code = client.post("/links", json={"url": "https://example.com/statystyki"}).json()["code"]
    assert client.delete(f"/links/{code}").status_code == 204

    r = client.get(f"/links/{code}/stats")

    assert r.status_code == 404
    assert r.json() == {"detail": "Nie ma takiego kodu"}


@pytest.mark.usefixtures("logged_in")
def test_delete_unknown_code_returns_404(client):
    r = client.delete("/links/nope")
    assert r.status_code == 404
    assert r.json() == {"detail": "Nie ma takiego kodu"}


@pytest.mark.usefixtures("logged_in")
def test_update_link_changes_url(client):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]

    r = client.put(f"/links/{code}", json={"url": "https://example.com/nowy"})

    assert r.status_code == 200
    assert r.json() == {"code": code, "short_url": f"/r/{code}", "url": "https://example.com/nowy"}


@pytest.mark.usefixtures("logged_in")
def test_update_persists_in_sqlite_without_resetting_clicks(client, db_path):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]
    client.get(f"/r/{code}", follow_redirects=False)
    client.get(f"/r/{code}", follow_redirects=False)

    client.put(f"/links/{code}", json={"url": "https://example.com/nowy"})

    with closing(sqlite3.connect(db_path)) as conn:
        row = conn.execute("SELECT url, clicks FROM links WHERE code = ?", (code,)).fetchone()
    assert row == ("https://example.com/nowy", 2)


@pytest.mark.usefixtures("logged_in")
def test_update_unknown_code_returns_404(client):
    r = client.put("/links/nope", json={"url": "https://example.com"})
    assert r.status_code == 404
    assert r.json() == {"detail": "Nie ma takiego kodu"}


@pytest.mark.usefixtures("logged_in")
def test_update_invalid_url_returns_422(client):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]
    assert client.put(f"/links/{code}", json={"url": "to nie jest url"}).status_code == 422


@pytest.mark.usefixtures("logged_in")
def test_update_missing_url_returns_422(client):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]
    assert client.put(f"/links/{code}", json={}).status_code == 422


@pytest.mark.usefixtures("logged_in")
def test_update_ignores_extra_fields(client, db_path):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]
    client.get(f"/r/{code}", follow_redirects=False)

    client.put(f"/links/{code}", json={"url": "https://example.com/nowy", "clicks": 999})

    with closing(sqlite3.connect(db_path)) as conn:
        row = conn.execute("SELECT clicks FROM links WHERE code = ?", (code,)).fetchone()
    assert row == (1,)


@pytest.mark.usefixtures("logged_in")
def test_redirect_uses_updated_url(client):
    code = client.post("/links", json={"url": "https://example.com/stary"}).json()["code"]
    client.put(f"/links/{code}", json={"url": "https://example.com/nowy"})

    r = client.get(f"/r/{code}", follow_redirects=False)

    assert r.status_code == 307
    assert r.headers["location"] == "https://example.com/nowy"
