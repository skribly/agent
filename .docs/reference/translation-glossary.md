# Translation glossary

The words every translation of Skribly Agent uses the same way. Read it before you translate or review a language
file, whether you are a person or an agent. The source text is Polish (it is the key of every entry); the English file
`src/renderer/src/i18n/en.json` is the reference for meaning. When the two seem to disagree, the Polish key wins.

## Kept in English, in every language and script

These stay exactly as written, in Latin letters, also in Japanese, Chinese, Arabic and Ukrainian. Inflect them with
the grammar of the language where it needs it (German "den Commit", Czech "do branche"), but never translate them.

| Kind               | Terms                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Products           | Skribly, Skribly Agent, Agent (when it means this app), Tracker (the Skribly Tracker), Skribly Core                                           |
| Agents and tools   | Claude, Claude Code, Codex, Cursor, Gemini, Copilot, Aider, Amp, OpenCode, herdr, Docker, VS Code, Open VSX                                   |
| Services           | GitHub, GitLab, Bitbucket, Linear, Jira, Notion, Slack, npm, Node                                                                             |
| Git words          | git, commit, push, pull, fetch, merge, rebase, cherry-pick, stash, diff, branch, tag, fork, worktree, HEAD, pull request, PR, merge request   |
| Technical terms    | skill, skills (and every skill name such as `agent-skills`), MCP, MCP server, CLI, API, JSON, YAML, token (of a language model), prompt, hook |
| Keys and shortcuts | Enter, Esc, Tab, Shift, Ctrl, Alt, Option, Cmd, ⌘, ⌥, ⇧, ⌃, F1 to F12, arrow keys                                                             |

Also unchanged: file names, paths, commands, flags (`--force`), addresses, e-mail addresses, version numbers and
anything in backticks.

## Fixed words per language

One concept, one word. Use these renderings everywhere, also inside longer sentences.

| English                | de                      | es                  | fr                | it                 | pt-BR            | uk                | cs                  | ja                 | zh-CN        | ar             |
| ---------------------- | ----------------------- | ------------------- | ----------------- | ------------------ | ---------------- | ----------------- | ------------------- | ------------------ | ------------ | -------------- |
| agent (a coding agent) | Agent                   | agente              | agent             | agente             | agente           | агент             | agent               | エージェント       | 智能体       | وكيل           |
| project                | Projekt                 | proyecto            | projet            | progetto           | projeto          | проєкт            | projekt             | プロジェクト       | 项目         | مشروع          |
| session                | Sitzung                 | sesión              | session           | sessione           | sessão           | сесія             | relace              | セッション         | 会话         | جلسة           |
| terminal               | Terminal                | terminal            | terminal          | terminale          | terminal         | термінал          | terminál            | ターミナル         | 终端         | الطرفية        |
| pane                   | Bereich                 | panel               | panneau           | riquadro           | painel           | панель            | panel               | ペイン             | 窗格         | لوحة           |
| task                   | Aufgabe                 | tarea               | tâche             | attività           | tarefa           | завдання          | úkol                | タスク             | 任务         | مهمة           |
| settings               | Einstellungen           | Ajustes             | Paramètres        | Impostazioni       | Configurações    | Налаштування      | Nastavení           | 設定               | 设置         | الإعدادات      |
| repository             | Repository              | repositorio         | dépôt             | repository         | repositório      | репозиторій       | repozitář           | リポジトリ         | 仓库         | مستودع         |
| folder                 | Ordner                  | carpeta             | dossier           | cartella           | pasta            | тека              | složka              | フォルダー         | 文件夹       | مجلد           |
| file                   | Datei                   | archivo             | fichier           | file               | arquivo          | файл              | soubor              | ファイル           | 文件         | ملف            |
| theme                  | Design                  | tema                | thème             | tema               | tema             | тема              | motiv               | テーマ             | 主题         | سمة            |
| shortcut               | Tastenkürzel            | atajo               | raccourci         | scorciatoia        | atalho           | сполучення клавіш | klávesová zkratka   | ショートカット     | 快捷键       | اختصار         |
| attention inbox        | Aufmerksamkeits-Eingang | bandeja de atención | boîte d'attention | casella attenzione | caixa de atenção | скринька уваги    | schránka pozornosti | 要対応ボックス     | 待处理收件箱 | صندوق الانتباه |
| additions              | Zusätze                 | complementos        | ajouts            | aggiunte           | complementos     | доповнення        | doplňky             | 追加機能           | 附加组件     | الإضافات       |
| plugin                 | Plugin                  | plugin              | plugin            | plugin             | plugin           | плагін            | plugin              | プラグイン         | 插件         | إضافة برمجية   |
| audit                  | Audit                   | auditoría           | audit             | audit              | auditoria        | аудит             | audit               | 監査               | 审计         | تدقيق          |
| plan                   | Plan                    | plan                | plan              | piano              | plano            | план              | plán                | 計画               | 计划         | خطة            |
| tour (the guide)       | Rundgang                | recorrido           | visite guidée     | tour guidato       | tour guiado      | огляд             | prohlídka           | ツアー             | 导览         | جولة تعريفية   |
| day / night (themes)   | Tag / Nacht             | día / noche         | jour / nuit       | giorno / notte     | dia / noite      | день / ніч        | den / noc           | 昼 / 夜            | 日间 / 夜间  | نهار / ليل     |
| Follow the system      | Wie das System          | Como el sistema     | Comme le système  | Come il sistema    | Como o sistema   | Як у системі      | Podle systému       | システムに合わせる | 跟随系统     | مثل النظام     |

## Voice and form

| Language | Address                         | Buttons and menu items                                 | Quotes     |
| -------- | ------------------------------- | ------------------------------------------------------ | ---------- |
| de       | du, lower case                  | infinitive: "Speichern"                                | „…“        |
| es       | tú                              | infinitive: "Guardar"                                  | «…» or “…” |
| fr       | vous                            | infinitive: "Enregistrer"                              | « … »      |
| it       | tu                              | infinitive: "Salva" is fine, keep one style per screen | «…» or “…” |
| pt-BR    | você                            | infinitive: "Salvar"                                   | “…”        |
| uk       | ви, lower case                  | infinitive: "Зберегти"                                 | «…»        |
| cs       | vy (vykání), lower case         | infinitive: "Uložit"                                   | „…“        |
| ja       | polite です・ます               | plain noun or 〜する: "保存"                           | 「…」      |
| zh-CN    | 你                              | plain verb: "保存"                                     | “…”        |
| ar       | Modern Standard Arabic, neutral | verbal noun: "حفظ"                                     | «…»        |

## Format rules

- Placeholders `{0}`, `{1}` stay, each exactly once as in the key; their order may change to suit the grammar.
- Plural entries are keyed by three Polish forms joined with `|` and hold an ICU plural message:
  `{n, plural, one {# file} other {# files}}`. `#` is the number. Give every category the language uses for whole
  numbers: German, Spanish, French, Italian, Portuguese and English `one`, `other`; Czech `one`, `few`, `other`;
  Ukrainian and Polish `one`, `few`, `many`; Arabic `zero`, `one`, `two`, `few`, `many`, `other`; Japanese and
  Chinese only `other`. `other` is always required.
- Keep the ellipsis character `…`, arrows, the middle dot `·` and the dash `—` where the source has them. Keep
  trailing punctuation and a trailing colon when the key has one.
- Keep a label about as short as the English one: buttons, tabs and menu items have little room.
- A value is never empty. If an entry is a proper name or a code that does not change, write it as it is.
