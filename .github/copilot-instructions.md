# Instrukcje dla GitHub Copilot

# API skracacza linków (FastAPI + SQLite)

Małe API do skracania linków. Zależności zarządza `uv` (wersje są w `uv.lock`). Pracuj w korzeniu repo.

Zasady dotyczące samego kodu Pythona (Pydantic, SQL, ustawienia, testy, Ruff) są w
`.github/instructions/python.instructions.md` i ładują się przy pracy z plikami `.py`.

## Ograniczenia

- Zależności dodawaj przez `uv add` (`--dev` dla narzędzi), nie przez `pip install`. Nie edytuj `uv.lock` ręcznie.
- Nie czytaj pliku `.env` i nie wypisuj jego zawartości. Plików `*.db` nie commituj.
- Commity piszesz w konwencji Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`, opcjonalnie z zakresem, np. `feat(frontend):`). Nie podpisuj commitów (bez `Co-Authored-By` i stopek o Claude).
- Nie obniżaj progu pokrycia (`--cov-fail-under=90`) i nie wyłączaj reguł Ruff przez `noqa`, żeby kontrole „przeszły”.
- Nie uruchamiaj serwera (`uvicorn`) w tle i nie zostawiaj go działającego. Do weryfikacji endpointów służy `TestClient` w testach.
- Hook blokuje `pip install`, `uv pip` i odczyt `.env` przez powłokę, więc nie próbuj tego obchodzić.

## Sposób pracy

1. Zmień kod i dopisz albo popraw test. Po każdej edycji `.py` hook uruchamia `ruff format` i `ruff check`.
2. `uv run python check.py` (albo `/api-review`, żeby dostać też recenzję zmian).
3. Pokaż użytkownikowi krótkie podsumowanie zmian i wynik kontroli.

Odpowiadaj po polsku, zwięźle.

## Komendy

```bash
uv sync                                          # instalacja zależności
uv run python check.py                           # ruff check + ruff format --check + pytest z pokryciem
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

## Automatyzacja w `.github/`

- `instructions/python.instructions.md`: zasady kodu, ładowane automatycznie dla `*.py` (`applyTo`).
- `hooks/api.json`: cztery hooki. `guard-api.sh` (`preToolUse`) blokuje `pip install`/`uv pip` oraz odczyt `.env` przez
  powłokę. `guard-git.sh` (`preToolUse`) blokuje wymuszony `git push` (dozwolony `--force-with-lease`). Oba dopasowują
  tekst całego wywołania, więc mogą dać fałszywy alarm, gdy takie słowa są w treści heredoca. `py-check.sh`
  (`postToolUse`) robi `ruff format` + `ruff check` po edycji `.py` (wymaga `jq` i `uv`, szuka `uv` też w `~/.local/bin`).
  `test-check.sh` (`postToolUse`) po edycji pliku w `tests/` od razu uruchamia dla niego `pytest --no-cov`.
- Agenci (tylko odczyt): `api-reviewer` (`agents/api-reviewer.agent.md`) ocenia wyłącznie backend, używany przez
  `/api-review`. `reviewer` (`agents/reviewer.agent.md`) ocenia cały diff, backend i frontend razem. `analyst`
  (`agents/analyst.agent.md`) planuje implementację przed zmianą kodu.
- `skills/api-review/SKILL.md`: `/api-review` uruchamia `check.py`, bierze `git diff` i przekazuje oba subagentowi
  `api-reviewer`.
- Pozwolenia na komendy terminala (`chat.tools.terminal.autoApprove`) są w ustawieniach VS Code, a nie w repo-hookach.
- CI: `.github/workflows/ci.yaml` uruchamia `check.py` przy PR-ach i pushach do `main`.
- Wersja dla Claude Code jest w `CLAUDE.md` i `.claude/`. Przy zmianie zasad aktualizuj ją razem z tym plikiem,
  z `instructions/python.instructions.md` i z plikami agentów w `agents/`.
