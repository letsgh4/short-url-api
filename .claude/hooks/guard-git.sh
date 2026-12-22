#!/usr/bin/env bash
# PreToolUse (Bash): blokuje wymuszony push (`--force`, `-f`, `+refspec`).
# `--force-with-lease` jest dozwolony, bo nie nadpisze cudzych commitów po cichu.
# Exit 2 = blokada wywołania, a stderr wraca do Claude'a jako powód.
# Celowo bez jq: to hook bezpieczeństwa i nie powinien przestać działać po cichu.

# Wejście to JSON: kontynuacje linii stają się spacją, nowe linie separatorem poleceń,
# a cudzysłowy z polecenia znikają. Niecytowany `"` zostaje i kończy pole JSON.
input=$(sed -e 's/\\\\\\n/ /g' -e 's/\\n/;/g' -e 's/\\t/ /g' -e 's/\\"//g' -e "s/'//g")

word='[^[:space:];&|"]+'
# `git` liczy się tylko tam, gdzie powłoka uruchamia polecenie, więc `echo "git push -f"` przechodzi.
# Początek: pole "command" albo separator lub podstawienie.
start='("command"[[:space:]]*:[[:space:]]*"|[;&|({`!])[[:space:]]*'
# Przedrostki, po których dalszy ciąg nadal jest poleceniem (także ZMIENNA=wartość i `bash -c`).
wrap="(if|then|do|else|elif|while|until|sudo|env|command|exec|nohup|time|nice|xargs|timeout|eval|([^[:space:];&|\"]*/)?(ba|z|da)?sh)"
arg="(-[ugn][[:space:]]+${word}|-${word}|[0-9]+[smhd]?)"
prefix="((${wrap}([[:space:]]+${arg})*|[[:alpha:]_][[:alnum:]_]*=[^[:space:];&|\"]*)[[:space:]]+)*"
# git [opcje globalne, np. -C katalog] push [argumenty] <flaga wymuszenia>
push="([^[:space:];&|\"]*/)?git([[:space:]]+(-[Cc][[:space:]]+${word}|-${word}))*[[:space:]]+push([[:space:]]+${word})*[[:space:]]+"
force="(--force|-[[:alnum:]]*f[[:alnum:]]*|\+${word})([^[:alnum:]_=-]|$)"

if grep -Eq "${start}${prefix}${push}${force}" <<<"$input"; then
  echo "Zablokowano: wymuszony push (git push --force) może nadpisać historię w zdalnym repozytorium. Użyj zwykłego 'git push' albo 'git push --force-with-lease'." >&2
  exit 2
fi

exit 0
