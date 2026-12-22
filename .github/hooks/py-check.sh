#!/usr/bin/env bash
# postToolUse: po zmianie pliku .py robi `ruff format` i `ruff check`.
# Przy błędach lintu zwraca JSON z additionalContext, żeby agent sam poprawił kod.
# Wymaga jq i uv; bez nich hook po prostu nic nie robi.
# Reaguje tylko na narzędzia edycji (nazwa zawiera edit/create/write/replace/insert/patch)
# i tylko na pliki .py z argumentów wywołania (nie z wyniku narzędzia).

# uv instaluje się domyślnie w ~/.local/bin, którego może nie być w PATH procesu.
PATH="$PATH:$HOME/.local/bin"

command -v jq >/dev/null 2>&1 || exit 0
command -v uv >/dev/null 2>&1 || exit 0

input=$(cat)

tool=$(jq -r '.toolName // .tool_name // empty' <<<"$input" 2>/dev/null)
grep -Eiq 'edit|create|write|replace|insert|patch' <<<"$tool" || exit 0

# Argumenty mogą przyjść jako obiekt albo jako tekst z JSON-em.
args=$(jq -r '(.toolArgs // .tool_input // empty) | if type == "string" then . else tojson end' <<<"$input" 2>/dev/null)
files=$(grep -oE '[^"\\[:space:],:]+\.py' <<<"$args" | grep -v '/\.venv/' | sort -u)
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

uv run --quiet ruff format "${existing[@]}" >/dev/null 2>&1

if ! out=$(uv run --quiet ruff check "${existing[@]}" 2>&1); then
  jq -n --arg msg "ruff check zgłasza błędy po edycji ${names}. Popraw je:
${out}" '{additionalContext: $msg}'
fi

exit 0
