import pytest
from fastapi.testclient import TestClient

from config import get_settings
from main import app


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test.db"
    monkeypatch.setenv("SHORT_URL_DB_PATH", str(path))
    get_settings.cache_clear()
    yield path
    get_settings.cache_clear()


@pytest.fixture
def client(db_path):
    with TestClient(app) as c:  # with => uruchamia lifespan (tworzy tabelę)
        yield c


@pytest.fixture
def logged_in(client):
    r = client.post("/auth/register", json={"username": "ala", "password": "tajne-haslo"})
    assert r.status_code == 201
