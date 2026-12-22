#!/usr/bin/env bash
# PostToolUse (Edit|Write): po zmianie pliku .py robi `ruff format` i `ruff check`.
# Przy błędach lintu zwraca JSON z additionalContext, żeby agent sam poprawił kod.
# (W PostToolUse exit 2 nie jest honorowany, więc wynik idzie przez stdout.)
# Wymaga jq i uv; bez nich hook po prostu nic nie robi.

# uv instaluje się domyślnie w ~/.local/bin, którego może nie być w PATH procesu.
PATH="$PATH:$HOME/.local/bin"

command -v jq >/dev/null 2>&1 || exit 0
command -v uv >/dev/null 2>&1 || exit 0

file=$(jq -r '.tool_input.file_path // empty')
[[ "$file" == *.py && "$file" != */.venv/* ]] || exit 0
[[ -f "$file" ]] || exit 0

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

uv run --quiet ruff format "$file" >/dev/null 2>&1

if ! out=$(uv run --quiet ruff check "$file" 2>&1); then
  jq -n --arg msg "ruff check zgłasza błędy po edycji ${file##*/}. Popraw je:
${out}" \
    '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $msg}}'
fi

exit 0
