# Архитектурная карта Project Wisp

Карта текущих процессов и зависимостей. Правила слоёв — в [desktop AGENTS](frontend/AGENTS.md), серверные правила — в [backend AGENTS](backend/AGENTS.md), семантика — в [индексе контрактов](frontend/docs/engine/README.md).

## Процессы и поток данных

```mermaid
flowchart LR
    UI["Renderer: React / SVG, ввод"] <-->|"typed window.wispAPI"| Bridge["Preload: contextBridge"]
    Bridge <-->|"IPC DTO"| Main["Main: окна, IPC validation, DI"]
    Main --> App["Application: use cases и ports"]
    App --> Domain["Domain: Character, Activity, Motion, Animation"]
    App --> Infra["Infrastructure adapters в Main"]
    Infra --> Worker["Memory worker / SQLite"]
    Infra --> OS["Platform adapters"]
    Infra --> Backend["Backend: Python / FastAPI"]
    Backend --> Provider["Внешний AI provider"]
```

Main публикует полный Brain state; Renderer отображает его и передаёт пользовательский ввод. Domain определяет поведение, физику и semantic timelines. Завершение визуального клипа не управляет логикой персонажа. IPC-формы — [shared contracts](frontend/src/shared/ipc-contracts.ts), интерфейсы внешних возможностей — [Application ports](frontend/src/application/ports).

Renderer использует React/SVG: [SpriteRenderer](frontend/src/renderer/components/Character/SpriteRenderer.tsx). Локальные presentation resources и Skin не пересекают процессную границу. Точная геометрия и fallback — [Render](frontend/docs/engine/RENDER_ENGINE.md), порядок и cadence IPC — [UI](frontend/docs/engine/UI_SPEC.md).

## Desktop и backend

Desktop в `frontend/` и backend в `backend/` имеют отдельные runtime, зависимости и deployment: [ADR-017](docs/adr/ADR-017-monorepo.md). Корневые scripts только запускают команды этих приложений; [подготовка и команды](README.md#подготовка).

Сетевой путь: Application port → Infrastructure adapter в Main → backend API. Адаптер проверяет и преобразует wire response до использования Application. Backend формирует AI-ответ и хранит provider credentials; локальные FSM, физика, анимация и память принадлежат desktop. Недоступность сервера не останавливает локальные действия.

Desktop и backend используют [единый API v1](docs/contracts/README.md). При заданном `WISP_BACKEND_URL` Main подключается к отдельному серверу. Иначе при наличии доступного личного ключа OpenAI Main управляет [локальным backend](docs/contracts/BACKEND_API_CONTRACT.md#7-личный-local-backend-desktop). Без настройки подключения работает Mock. [Поддерживаемые сценарии сервера](backend/docs/README.md#поддерживаемые-сценарии).

Windows — первая платформа приёмки. ОС-зависимые возможности скрыты за platform adapters; Linux/macOS сохраняют capability fallback. Причины отдельных решений — в [ADR](docs/adr/README.md), пользовательские сценарии — в [каталоге поведения](frontend/docs/behaviors/README.md).
