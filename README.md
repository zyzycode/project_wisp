# Project Wisp

Desktop AI-компаньон на Electron + React + TypeScript и Python/FastAPI backend. Desktop runtime и локальная память работают offline-first; внешние AI-вызовы идут через Main и сервер. Windows — первая платформа приёмки, Linux/macOS сохраняются с capability fallback.

## Структура

- `frontend/` — desktop-код, тесты, ассеты, документация в `frontend/docs/`, независимый `asset-pipeline/`, npm dependencies, Vite/Electron/TypeScript configs и desktop tooling.
- `backend/` — серверный Python-код, документация в `backend/docs/`, pytest, requirements и локальный server `.env`.
- `docs/` — общие продуктовые и межкомпонентные материалы. Wire-контракты — в `docs/contracts/`, общие fixtures — в `docs/contracts/fixtures/`.
- `.agents/agents/` — общие роли. `AGENTS.md` — общие правила, `frontend/AGENTS.md` и `backend/AGENTS.md` — scoped правила.
- `scripts/` — только корневые launchers и их тесты. Корневой Node CLI `scripts/wisp.mjs` запускает команды без новых зависимостей; package.json и lockfile находятся только в `frontend/`. npm dependencies и их lockfile — в `frontend/`, Python-окружение — в `backend/.venv/`.

## Подготовка

Проверенный runtime: Node.js 24, npm 10+, Python 3.12+. Тесты памяти требуют `node:module.registerHooks`; Node 22.13 недостаточен. Все команды ниже выполняются из корня репозитория.

```powershell
npm --prefix frontend install
python -m venv backend/.venv
./backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
```

На Linux/macOS используйте `backend/.venv/bin/python`. Для обычного запуска выполните `node scripts/wisp.mjs dev`. Без внешнего адреса и сохранённого ключа работает локальный Mock. Для личного подключения добавьте ключ OpenAI в меню «Подключение AI». После перезапуска Main сам запустит локальный backend и остановит его при выходе. В этом режиме `backend/.env` не используется.

Launcher выбирает Python из `backend/.venv`, затем из PATH. Путь к другому интерпретатору можно указать через `$env:WISP_PYTHON = 'C:/path/to/python.exe'`. Он также используется для тестов манифеста.

## Команды из корня

| Команда | Действие |
|---|---|
| `node scripts/wisp.mjs dev` | Запустить desktop через Vite, Ctrl+C останавливает Wisp |
| `node scripts/wisp.mjs dev:frontend` | Запустить desktop через npm с теми же настройками AI |
| `node scripts/wisp.mjs dev:backend` | Запустить отдельный операторский backend на loopback |
| `node scripts/wisp.mjs typecheck` | Desktop TypeScript check |
| `node scripts/wisp.mjs test` | Launcher tests → desktop tests → Python manifest tests → backend pip check → backend pytest |
| `node scripts/wisp.mjs test:frontend` | Только desktop tests; последующие аргументы передаются Vitest |
| `node scripts/wisp.mjs test:backend` | Только серверные tests, без внешнего AI |
| `node scripts/wisp.mjs check:backend` | Проверка установленных Python dependencies |
| `node scripts/wisp.mjs test:tooling` | Проверка lifecycle и конфигурации корневых launchers |
| `node scripts/wisp.mjs test:python` | Python unit-tests desktop manifest tooling |
| `node scripts/wisp.mjs sprites:validate` | Read-only проверка готовых ассетов и manifest |

## Отдельный сервер

Для отдельного сервера настройте `backend/.env` по [инструкции backend](backend/docs/README.md#запуск). Если файла ещё нет, скопируйте `backend/.env.example`. Задайте ключ выбранного провайдера (OpenAI или Gemini). Секреты не коммитьте.

В первом терминале запустите сервер. Порт по умолчанию — 8000. Если он занят, задайте `$env:WISP_BACKEND_PORT = '8001'` перед запуском и укажите тот же порт в URL во втором терминале.

```powershell
node scripts/wisp.mjs dev:backend
```

Во втором терминале запустите desktop из корня проекта.

```powershell
$env:WISP_BACKEND_URL = 'http://127.0.0.1:8000'
node scripts/wisp.mjs dev:frontend
```

Внешний URL имеет приоритет над сохранённым личным ключом. Для возврата к настройкам приложения удалите переменную из текущей сессии (`Remove-Item Env:WISP_BACKEND_URL`) и перезапустите desktop. Обе команды запуска desktop отключают AI events через `WISP_AI_EVENTS_ENABLED=false`. Версия API фиксирована (`/v1`).

HTTP loopback допустим в development; packaged/remote backend требует HTTPS. Build-команды находятся в `frontend/package.json`, но `npm run build` запрещён инженерными правилами и не используется для verification.

## Документация

- [AGENTS.md](AGENTS.md) — общие границы, роли и gates.
- [docs/README.md](docs/README.md) — navigator минимального контекста.
- [Архитектура](ARCHITECTURE.md), [ADR-017](docs/adr/ADR-017-monorepo.md) — структура и границы процессов.
- [Frontend](frontend/docs/README.md) — движки, сценарии и Windows-приёмка.
- [Backend](backend/docs/README.md) — сценарии и настройка сервера.
- [Общие API-контракты](docs/contracts/README.md) — wire v1 и fixtures.
- [GitHub Issues](https://github.com/zyzycode/project_wisp/issues) и [Project](https://github.com/users/zyzycode/projects/1) — задачи и статусы.

Графику предоставляет внешний художник-человек. Готовые спрайты — `frontend/public/assets/sprites/`; при отсутствии ассета — fallback и требования в отчёте задачи. `frontend/asset-pipeline/` сохраняет независимые инструкции и не запускается общим dev/test; `discord_orcestrations/` остаётся отдельным внешним scope.
