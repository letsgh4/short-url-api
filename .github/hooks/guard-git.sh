#!/usr/bin/env bash
# preToolUse: blokuje wymuszony push (`--force`, `-f`, `+refspec`) w `git push`
# (odpowiednik .claude/hooks/guard-git.sh). `--force-with-lease` jest dozwolony,
# bo nie nadpisze cudzych commitów po cichu.
# Deny = exit 2 + JSON {"permissionDecision":"deny",...} na stdout, powód na stderr.
#
# Celowo bez jq i bez zależności od nazw pól payloadu (nazwy argumentów narzędzi nie są
# udokumentowane): dopasowuje surowy tekst wywołania, tak jak guard-api.sh. Daje fałszywe
# alarmy, gdy takie słowa są w treści heredoca. Nazwa narzędzia służy tylko do zawężenia
# reguł do powłoki.

input=$(cat)

tool=$(grep -oE '"(toolName|tool_name)"[[:space:]]*:[[:space:]]*"[^"]*"' <<<"$input" | head -n1 | sed -E 's/.*:[[:space:]]*"([^"]*)"/\1/')

deny() {
  echo "Zablokowano: $1" >&2
  printf '{"permissionDecision":"deny","permissionDecisionReason":"%s"}\n' "$1"
  exit 2
}

is_shell=0
if [[ -z "$tool" ]] || grep -Eiq 'bash|powershell|shell|terminal|exec|command' <<<"$tool"; then
  is_shell=1
fi

# Bez wymogu granicy "początku polecenia" (jak w guard-api.sh): wejście to surowy JSON,
# więc przed "git" zwykle stoi cudzysłów pola "command", nie separator powłoki.
word='[^[:space:];&|"]+'
# git [opcje globalne, np. -C katalog] push [argumenty] <flaga wymuszenia>
push="git([[:space:]]+(-[Cc][[:space:]]+${word}|-${word}))*[[:space:]]+push([[:space:]]+${word})*[[:space:]]+"
force="(--force|-[[:alnum:]]*f[[:alnum:]]*|\+${word})([^[:alnum:]_=-]|$)"

if ((is_shell)); then
  if grep -Eq "${push}${force}" <<<"$input"; then
    deny "wymuszony push (git push --force) może nadpisać historię w zdalnym repozytorium. Użyj zwykłego 'git push' albo 'git push --force-with-lease'."
  fi
fi

exit 0
