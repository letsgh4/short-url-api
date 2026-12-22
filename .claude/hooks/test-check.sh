#!/usr/bin/env bash
# PostToolUse (Edit|Write): po zmianie pliku .py w tests/ uruchamia go przez pytest.
# Przy niepowodzeniu zwraca JSON z additionalContext, żeby agent zobaczył wynik testów.
# Wymaga jq i uv; bez nich hook po prostu nic nie robi.

# uv instaluje się domyślnie w ~/.local/bin, którego może nie być w PATH procesu.
PATH="$PATH:$HOME/.local/bin"

command -v jq >/dev/null 2>&1 || exit 0
command -v uv >/dev/null 2>&1 || exit 0

file=$(jq -r '.tool_input.file_path // empty')
root=${CLAUDE_PROJECT_DIR:-$PWD}
[[ "$file" == "$root"/tests/*.py && -f "$file" ]] || exit 0

cd "$root" || exit 0

# --no-cov: próg pokrycia z pyproject.toml dotyczy całego zestawu, nie pojedynczego pliku.
out=$(uv run --quiet pytest "$file" --no-cov 2>&1)
status=$?

# 5 = pytest nie znalazł testów w pliku (np. conftest.py), to nie jest błąd.
((status == 0 || status == 5)) && exit 0

jq -n --arg msg "pytest nie przeszedł po edycji ${file#"$root"/} (kod $status). Popraw błędy:
$(tail -n 80 <<<"$out")" \
  '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $msg}}'

exit 0
