# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# API skracacza linków (FastAPI + SQLite)

Małe API do skracania linków. Zależności zarządza `uv` (wersje są w `uv.lock`). Pracuj w korzeniu repo.

## Zasady

- Walidacja wejścia i wyjścia przez modele Pydantic. URL-e waliduj typem `HttpUrl`.
- SQL zawsze parametryzowany (`?`), nigdy sklejany z danych użytkownika. Wiersze jako `sqlite3.Row`.
- Połączenie z bazą dostajesz przez zależność `get_db` (jedno na żądanie, zamykane po nim). Nie otwieraj własnych połączeń w endpointach.
- Kody generuj przez `secrets` (nie `random`), małe litery i cyfry. Kolizje klucza: ponawiaj do `MAX_CODE_ATTEMPTS`, potem HTTP 503.
- Przekierowanie zwiększa `clicks` atomowo (`UPDATE ... RETURNING`). Nieznany kod to 404. Zachowaj `redirect_status` z ustawień.
- Ustawienia tylko przez `config.Settings` (prefiks `SHORT_URL_`, opcjonalnie `.env`). Nie czytaj `os.environ` w kodzie aplikacji.
- `get_settings()` jest cache'owane. Test zmieniający zmienne środowiskowe musi wyczyścić cache (`get_settings.cache_clear()`), tak jak fixture `db_path`.
- Nowy kod ma testy. Pokrycie gałęzi musi zostać na poziomie ≥ 90% (wymusza to pytest). Nie obniżaj progu, żeby coś „przeszło”.
- Ruff: linia do 100 znaków, reguły `E, F, I, UP, B, SIM`. Nie wyłączaj reguł przez `noqa`, dopóki da się poprawić kod.
- Zależności dodawaj przez `uv add` (`--dev` dla narzędzi), nie przez `pip install`. Nie edytuj `uv.lock` ręcznie.
- Nie czytaj pliku `.env` i nie wypisuj jego zawartości. Plików `*.db` nie commituj.
- Commity piszesz w konwencji Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`, opcjonalnie z zakresem, np. `feat(frontend):`). Nie podpisuj commitów (bez `Co-Authored-By` i stopek o Claude).

## Sposób pracy

1. Zmień kod i dopisz albo popraw test. Po każdej edycji `.py` hook uruchamia `ruff format` i `ruff check`.
2. `uv run python check.py` (albo `/api-review`, żeby dostać też recenzję zmian).
3. Pokaż użytkownikowi krótkie podsumowanie zmian i wynik kontroli.
4. Nie uruchamiaj serwera (`uvicorn`) w tle i nie zostawiaj go działającego. Do weryfikacji endpointów służy `TestClient` w testach.

Odpowiadaj po polsku, zwięźle.

## Komendy

```bash
uv sync                                          # instalacja zależności
uv run python check.py                           # ruff check + ruff format --check + pytest z pokryciem (to samo robi CI)
uv run ruff format . && uv run ruff check --fix .  # naprawa formatowania i prostych błędów
uv run pytest tests/test_main.py                 # jeden plik
uv run pytest tests/test_main.py::test_create_and_redirect   # jeden test
uv run uvicorn main:app --reload                 # lokalny serwer (/docs = Swagger)
cd frontend && npm test                          # testy frontendu (Vitest); `npm run build` robi typecheck + build
```

## Architektura

- Płaski układ, bez pakietu (`package = false`, `pythonpath = ["."]`): `main.py` (aplikacja i endpointy),
  `config.py` (`Settings`, `get_settings`), `db.py` (`connect`, `init_db`, zależność `get_db`, `SCHEMA`), `check.py` (kontrole jakości).
- Endpointy: `POST /links` (201, zwraca `code` i `short_url` = `/r/{code}`), `GET /r/{code}` (przekierowanie, licznik),
  `GET /links/{code}/stats`, `PUT /links/{code}` i `DELETE /links/{code}` (wymagają sesji: 401 bez niej, 403 dla cudzego linku,
  404 dla nieznanego kodu), `/auth/register|login|logout|me` (`auth.py`: hasła `scrypt`, sesja w ciasteczku `HttpOnly`),
  `GET /ready` (readiness probe: 200 albo 503, gdy baza nie działa).
  Middleware `log_duration` loguje czas każdego żądania (poza `/ready`); z `duration_ms=` korzysta dashboard Grafany.
- Tabele `links(code PK, url, clicks, created_at, owner_id)`, `users` i `sessions` powstają w `lifespan` przez `init_db`.
  Jedyna migracja to dodanie `owner_id` do starej bazy (linki bez właściciela nie da się zmienić ani usunąć). Zmiana schematu
  wymaga świadomej decyzji, bo `CREATE TABLE IF NOT EXISTS` nie zmieni istniejącej bazy.
- Testy w `tests/`: `conftest.py` (fixtures `db_path` i `client` na tymczasowej bazie), `test_main.py`, `test_config.py`.
  `TestClient` musi działać w `with`, bo wtedy startuje `lifespan` i powstaje tabela.

- `frontend/`: osobna aplikacja Vite + TypeScript (bez frameworka, własny `package.json`). `src/api.ts` (klient API),
  `src/storage.ts` (historia w `localStorage`, bo API nie ma listy linków), `src/main.ts` (DOM). Dev serwer proxy'uje
  `/links` i `/r` do API (`vite.config.ts`), więc nie ma CORS. Dane użytkownika wstawiaj przez `textContent`, nigdy `innerHTML`.
  Hooki, `check.py` i CI nie obejmują frontendu (sprawdzaj ręcznie `npm test` i `npm run build`).

## Automatyzacja w `.claude/`

- `settings.json`: allowlista komend `uv sync`, `uv run pytest|ruff|python check.py`. `uv add/remove/lock` i `uvicorn` wymagają zgody (`ask`).
  Zablokowane są `pip install`, `uv pip` i odczyt `.env`.
- Hooki: `guard-api.sh` (PreToolUse) blokuje `pip install`/`uv pip` oraz odczyt `.env` przez powłokę. `guard-git.sh` (PreToolUse)
  blokuje wymuszony `git push` (dozwolony `--force-with-lease`). Oba dopasowują tekst całego polecenia, więc dają fałszywe
  alarmy, gdy takie słowa są w treści heredoca. `py-check.sh` (PostToolUse) robi `ruff format` + `ruff check` po edycji `.py`
  (wymaga `jq` i `uv`, szuka `uv` też w `~/.local/bin`). `test-check.sh` (PostToolUse) po edycji pliku w `tests/` od razu
  uruchamia dla niego `pytest --no-cov`.
- Agenci (tylko odczyt): `api-reviewer` ocenia wyłącznie backend (konwencje API, używany przez `/api-review`); `reviewer`
  ocenia cały diff, backend i frontend razem; `analyst` planuje implementację przed zmianą kodu (pliki do zmiany, podejście,
  przypadki brzegowe, wymagane testy).
- Agent `docker-docs` (tylko odczyt repo) odpowiada na pytania o Dockera wyłącznie z `docs.docker.com`, przeglądanego przez Playwright MCP, i podaje źródła.
- `/api-review` uruchamia `check.py`, bierze `git diff` i przekazuje oba subagentowi `api-reviewer`.
- CI: `.github/workflows/ci.yaml` uruchamia `check.py` przy PR-ach i pushach do `main`.
- Wersja dla Copilota jest w `.github/` (instrukcje, hooki, agent, skill). Przy zmianie zasad aktualizuj ją razem z tym plikiem
  i z plikami agentów w `.claude/agents/`.
