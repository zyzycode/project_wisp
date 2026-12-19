# Backend Wisp

> [!NOTE]
> **Статус реализации: Alpha, локальная разработка.** Текущая dev-БД расходная: при изменении схемы её можно целиком удалить и создать заново; добавлять миграции ради сохранения локальных данных не требуется. Каноническое правило и границы — [AGENTS §2](../../AGENTS.md#2-архитектура-и-контракты). Требования к постоянной СУБД, миграциям и сохранению данных при внешней поставке определяются отдельно.

> [!IMPORTANT]
> **Unified v1 Alpha:** backend и desktop используют один актуальный контракт.
> Wire-поля `version` и поддержки старых клиентов нет; desktop и backend обновляются совместно.
> Chat/touch всегда возвращают appraisal. Список маршрутов приведён ниже.

Backend формирует AI-ответы и ведёт служебный учёт запросов.
[Логирование](LOGGING.md) · [Архитектура и ORM-модели](ARCHITECTURE.md) · [Context/Prompt Engine](CONTEXT_PROMPT_ENGINE.md) ·
[API-контракты и fixtures](../../docs/contracts/README.md).

## Поддерживаемые сценарии

| Сценарий | Маршрут | Описание возможностей |
|---|---|---|
| **Chat** | `POST /v1/chat` | Полноценный диалог: история сообщений, контекст локальной памяти фактов, карточка взаимодействия и семантическая appraisal (оценка тона) |
| **Events** | `POST /v1/events` | Подтверждённые игровые и социальные события, text-only ответ |
| **Touch** | `POST /v1/touch` | Мгновенный физический контакт (клик мышью): без текстовой истории, короткая эмоциональная реакция и оценка взаимодействия |
| **Observation** | `POST /v1/observation` | Фоновая реакция на активное приложение и заголовок окна пользователя (`appName`, `windowTitle`) |
| **Screen capability** | `GET /v1/screen-observation/capability` | Проверка доступности анализа изображения без вызова модели |
| **Screen observation** | `POST /v1/screen-observation` | Однократный анализ выбранного фрагмента экрана через личный backend OpenAI, без кеширования ответа. [Ограничения и согласие](../../docs/contracts/BACKEND_API_CONTRACT.md#9-screen-a01-одноразовое-визуальное-наблюдение-192) |
| **Summary** | `POST /v1/summary` | Сжатие накопившихся пар реплик в лаконичное резюме диалога |
| **Health** | `GET /health` | Healthcheck HTTP-сервера |


Ответы — JSON без streaming. Один активный провайдер на процесс: OpenAI (default, `gpt-6-sol`) или Gemini;
не более одного generation inference на запрос. Gemini предварительно считает
токены через официальный countTokens в пределах того же deadline; OpenAI сохраняет
консервативную оценку. [Точность и ограничения](CONTEXT_PROMPT_ENGINE.md#бюджет-и-ошибка).
Сервер не хранит диалоги и память
на диске: SQLite содержит служебный учёт, кеш ответов — только RAM до 10 минут.
Схемы и точные ограничения — в [общих контрактах](../../docs/contracts/README.md).

## Где находится логика

- [Архитектура](ARCHITECTURE.md) — путь запроса, слои, ресурсы и SQLite ledger.
- [Context/Prompt Engine](CONTEXT_PROMPT_ENGINE.md) — карта файлов, типы сценариев,
  правила личности, сборка контекста и бюджет.
- [CompletionService](../wisp_backend/completion/service.py) — повтор request ID,
  deadline, cancellation и завершение учёта.
- [Scenario policies](../wisp_backend/completion/policies.py) — связь сценария с
  типом контекста, prompt builder, проверкой ответа и лимитами.

## Запуск

Для обычного desktop-запуска используйте из корня `node scripts/wisp.mjs dev`.
Личный ключ OpenAI задаётся в меню приложения; Main запускает принадлежащий ему
локальный backend и передаёт секрет только по закрытому stdin. Этот режим не читает
`.env`, не вызывает провайдера при старте/health и завершается вместе с desktop.
Точный bootstrap, защита и lifecycle — в [контракте личного backend](../../docs/contracts/BACKEND_API_CONTRACT.md#7-личный-local-backend-desktop).
Python и зависимости backend должны быть установлены; их упаковка в приложение
пока не предусмотрена. Следующие инструкции — для отдельного операторского сервера.

Из `backend/`, Python 3.12+, Windows PowerShell:

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
```

Linux/macOS:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

Создайте `backend/.env` по [.env.example](../.env.example), задайте `WISP_AI_PROVIDER`
и соответствующий `OPENAI_API_KEY` или `GEMINI_API_KEY`. Без выбора провайдера используется OpenAI. Все параметры и подсказки —
в шаблоне; process environment имеет приоритет. После изменений нужен перезапуск.
Секреты не коммитятся. Состав зависимостей — в [requirements.txt](../requirements.txt).

Из корня репозитория: `node scripts/wisp.mjs dev:backend`.
Адрес по умолчанию — `http://127.0.0.1:8000`, Swagger — `/docs`.
Запускать один ASGI worker. Внешний доступ и условия передачи данных провайдеру
определены в [API-контракте](../../docs/contracts/BACKEND_API_CONTRACT.md#6-данные-сроки-хранения-и-удаление).

## Проверки и тестирование

> [!TIP]
> **Приоритет на этапе Alpha:** функционал важнее избыточного тестирования.
> В повседневной разработке запускаются **только базовые или затронутые тесты** (например, `.venv/bin/pytest tests/<затронутый_модуль>.py`), что занимает считанные секунды. Полный прогон всех тестов выполняется только перед релизом.

* **Быстрый базовый / точечный запуск (Dev):**
  ```sh
  .venv/bin/pytest tests/api/test_interaction.py -q
  ```
* **Полный релизный прогон (CI):**
  Из корня: `node scripts/wisp.mjs check:backend`, затем `node scripts/wisp.mjs test:backend`.

## Лицензия

Backend поставляется под [MIT license](../LICENSE).
