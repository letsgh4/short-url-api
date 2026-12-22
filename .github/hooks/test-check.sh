#!/usr/bin/env bash
# postToolUse: po zmianie pliku tests/*.py uruchamia go przez pytest
# (odpowiednik .claude/hooks/test-check.sh).
# Przy niepowodzeniu zwraca JSON z additionalContext, żeby agent zobaczył wynik testów.
# Wymaga jq i uv; bez nich hook po prostu nic nie robi.
# Reaguje tylko na narzędzia edycji (nazwa zawiera edit/create/write/replace/insert/patch)
# i tylko na pliki tests/*.py z argumentów wywołania (nie z wyniku narzędzia).

# uv instaluje się domyślnie w ~/.local/bin, którego może nie być w PATH procesu.
PATH="$PATH:$HOME/.local/bin"

command -v jq >/dev/null 2>&1 || exit 0
command -v uv >/dev/null 2>&1 || exit 0

input=$(cat)

tool=$(jq -r '.toolName // .tool_name // empty' <<<"$input" 2>/dev/null)
grep -Eiq 'edit|create|write|replace|insert|patch' <<<"$tool" || exit 0

# Argumenty mogą przyjść jako obiekt albo jako tekst z JSON-em.
args=$(jq -r '(.toolArgs // .tool_input // empty) | if type == "string" then . else tojson end' <<<"$input" 2>/dev/null)
files=$(grep -oE '[^"\\[:space:],:]+\.py' <<<"$args" | grep -v '/\.venv/' | grep -E '(^|/)tests/[^/]+\.py$' | sort -u)
[[ -n "$files" ]] || exit 0

cd "$(dirname "$0")/../.." || exit 0

existing=()
names=""
while IFS= read -r f; do
  [[ -f "$f" ]] || continue
  existing+=("$f")
  names+="${f##*/} "
done <<<"$files"
((${#existing[@]})) || exit 0
names=${names% }

# --no-cov: próg pokrycia z pyproject.toml dotyczy całego zestawu, nie pojedynczego pliku.
out=$(uv run --quiet pytest "${existing[@]}" --no-cov 2>&1)
status=$?

# 5 = pytest nie znalazł testów w pliku (np. conftest.py), to nie jest błąd.
((status == 0 || status == 5)) && exit 0

jq -n --arg msg "pytest nie przeszedł po edycji ${names} (kod $status). Popraw błędy:
$(tail -n 80 <<<"$out")" '{additionalContext: $msg}'

exit 0
