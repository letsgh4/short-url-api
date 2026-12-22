from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Konfiguracja z env (prefiks SHORT_URL_) lub pliku .env."""

    model_config = SettingsConfigDict(env_prefix="SHORT_URL_", env_file=".env", extra="ignore")

    db_path: Path = Path("links.db")
    code_length: int = Field(default=4, ge=3, le=32)
    redirect_status: int = Field(default=307, ge=300, le=399)
    session_ttl_seconds: int = Field(default=86400, ge=60)
    cookie_secure: bool = False  # włącz, gdy API stoi za HTTPS


@lru_cache
def get_settings() -> Settings:
    return Settings()
