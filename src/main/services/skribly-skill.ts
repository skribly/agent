/*
 * This service contains the Skribly skill instructions for coding agents.
 * It writes those instructions into the supported skill directories of a project.
 * The "skribly" skill teaches an agent (Claude Code, Codex) to delegate work to other agents through the `skribly` command.
 * In Skribly panels the command is always in PATH and SKRIBLY_TERMINAL points at the calling panel ("current").
 * The files are written through the containment helper (contained.ts): a skill folder of a cloned repository that is a
 * symbolic link, or a SKILL.md that is one, is refused instead of followed out of the project.
 */
import { replaceFile } from './contained'
import { getProject } from './projects'

export const SKRIBLY_SKILL = `---
name: skribly
description: Orchestrate other coding agents running in Skribly Agent — start a reviewer or implementer (Claude, Codex, Gemini, Cursor…) in its own pane or git worktree, prompt it, wait for its state and read its output. Use when work can be delegated or parallelised, or when the user asks to involve another agent. / Deleguj pracę innym agentom w Skribly.
---

# Skribly — praca z innymi agentami

Pracujesz w panelu aplikacji Skribly. Polecenie \`skribly\` (wynik w JSON) steruje innymi panelami i agentami.
Bez CLI: serwer MCP \`skribly mcp\` daje narzędzia \`skribly_*\`, domyślnie tylko te, które niczego nie zmieniają. Narzędzia, które coś zmieniają, są dostępne tylko przy \`skribly mcp --allow-writes\`, a każde ich wywołanie czeka, aż osoba zezwoli na nie w aplikacji.

## Kiedy delegować
- Niezależna recenzja zmian (inny model widzi inne błędy) — reviewer tylko czyta, nie edytuje.
- Równoległe, rozłączne części zadania — każda w osobnym worktree.
- Długie zadanie poboczne (testy, migracja, dokumentacja), które nie blokuje Twojej pracy.
Nie deleguj drobiazgów, które zrobisz szybciej sam.

## Zasady
- **Nigdy dwóch agentów edytujących ten sam katalog.** Implementer dostaje własny worktree (\`--worktree <gałąź>\`); reviewer w tym samym katalogu tylko czyta.
- Nadawaj nazwy (\`reviewer\`, \`impl-api\`) i używaj ich jako celu.
- Prompt ma być samowystarczalny: cel, pliki, kryteria ukończenia, czego nie ruszać, w jakiej formie oddać wynik.
- Agent w stanie \`blocked\` czeka na zgodę — sprawdź (\`skribly agent read\`), a decyzje ryzykowne zostaw użytkownikowi.
- Po pracy: przejrzyj diff w worktree, scal albo poproś o poprawki; worktree usuń (\`skribly worktree remove\`), gałąź zostaje.

## Polecenia
\`\`\`sh
skribly agent list                                   # agenci i ich stany: working | blocked | done | idle | exited
skribly agent start reviewer --kind codex --prompt "Zrecenzuj zmiany z git diff main…HEAD. Tylko czytaj; wypisz problemy z plikiem i linią."
skribly agent start impl-api --kind claude --worktree feature/api --prompt "…"
skribly agent prompt reviewer "Sprawdź jeszcze obsługę błędów w src/api" --wait --timeout 900   # czeka na koniec tury i zwraca wynik
skribly agent wait impl-api --until done,blocked --timeout 1800
skribly agent read reviewer --lines 120               # ekran i ostatnie linie jako tekst
skribly agent explain reviewer                        # dlaczego taki stan (reguła + ekran)
skribly worktree list | create <gałąź> | remove <gałąź>
skribly pane run <cel> "npm test" && skribly pane wait-output <cel> "passed|failed" --timeout 600
skribly notify "Gotowe" "Recenzja zakończona"
\`\`\`
Cel to id panelu, nazwa albo \`current\` (Twój panel). Czasy w sekundach. Kod wyjścia 124 = przekroczony czas.
`

export function installSkriblySkill(projectId: string): string[] {
  const project = getProject(projectId)
  const written: string[] = []
  for (const rel of ['.claude/skills/skribly/SKILL.md', '.agents/skills/skribly/SKILL.md']) {
    written.push(replaceFile(project.path, rel.split('/'), SKRIBLY_SKILL))
  }
  return written
}
