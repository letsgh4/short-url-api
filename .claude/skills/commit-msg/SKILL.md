---
name: commit-msg
description: Analizuje zmiany w indeksie (git diff --staged) i proponuje komunikat w konwencji Conventional Commits. Nie robi commita.
disable-model-invocation: true
allowed-tools: Bash(git diff *)
---

## Pliki w indeksie

!`git diff --staged --stat`

## Zmiany (bez plików lock)

!`git diff --staged -- . ':!uv.lock' ':!frontend/package-lock.json'`

## Instrukcje

1. Analizuj wyłącznie powyższy wynik `git diff --staged`. Zmiany spoza indeksu nie należą do komunikatu.
2. Jeśli lista plików jest pusta, napisz, że w indeksie nic nie ma (trzeba najpierw użyć `git add`), i zakończ.
3. Zaproponuj jeden komunikat po angielsku w formacie `typ(zakres): opis`:
   - typ: `feat`, `fix`, `docs`, `test`, `chore` albo `refactor`;
   - zakres jest opcjonalny, np. `frontend`;
   - opis w trybie rozkazującym, małą literą, bez kropki na końcu, a cała pierwsza linia do 72 znaków;
   - treść (po pustej linii) tylko wtedy, gdy trzeba wyjaśnić, co się zmieniło i dlaczego;
   - zmianę łamiącą zgodność oznacz `!` po typie lub zakresie i stopką `BREAKING CHANGE:`.
4. Nie dodawaj `Co-Authored-By` ani stopek o Claude.
5. Jeśli zmiany są niezależne od siebie, zaproponuj podział na osobne commity i komunikat dla każdego.
6. Pokaż komunikat w bloku kodu i dodaj jedno zdanie uzasadnienia po polsku.
7. Nie wykonuj `git commit`, `git add` ani `git push`. Decyzję podejmuje użytkownik.
