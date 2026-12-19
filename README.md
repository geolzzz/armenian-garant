# armenian-garant

Правовая система по законодательству Республики Армения (прототип без базы данных).
Правила проекта — `CLAUDE.md`, источники — `SOURCES.md`, шаги сборки — `prompts/` (см. `prompts/README.md`).

## Запуск

Нужны Node.js 20.9+ (лучше 22 LTS) и Git.

```bash
npm install
npm run dev                  # http://localhost:3000 (hy / ru / en)
```

Сайт работает и без ключа ИИ: поиск, карточки, переводы из базы. ИИ-юрист, ИИ-поиск и перевод
включаются, если в `.env.local` указан ключ (вписывайте его в файл сами, не в чат):

```bash
NVIDIA_API_KEY=ваш_ключ
AI_MODELS='[{"endpoint":"nvidia","model":"nvidia/nemotron-3.5-super-vl-120b-a12b","extra":{"chat_template_kwargs":{"enable_thinking":false}}},{"endpoint":"nvidia","model":"nvidia/nemotron-3-ultra-550b-a55b"}]'
```

Остальные переменные — в `.env.example`, подробности — `docs/ask.md`.

Мониторинг изменений, Telegram-бот и черновики для канала — `docs/monitoring.md`.

Подробная инструкция для проверки на своём компьютере (рабочий режим, что отличается от полной версии, задание для Claude в Chrome) — `docs/local-run.md`.

Проверки: `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`.

## Скрипты сбора данных (Python 3.11+)

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/common/http.py --selftest
```

`scripts/common/http.py` — общий HTTP-клиент: 1 запрос/сек на домен, кэш в `data/raw/http_cache/`,
robots.txt, повторы при ошибках, User-Agent из `SCRAPER_USER_AGENT`.

## Где что

- `app/[locale]/…` — страницы; язык в URL, армянский по умолчанию.
- `messages/{hy,ru,en}.json` — строки интерфейса; `i18n/` — настройка next-intl; `proxy.ts` — выбор языка.
- `lib/data/` — слой данных (`getActList`, `getAct`, `getArticle`, `getEditions`, `getPractice`, `getFaq`).
  Реализация над файлами — `file-source.ts`, выбор реализации — `index.ts`.
- `public/data/` — рабочий набор: `acts/index.json`, `acts/{id}.json`, `practice/{id}.json`, `faq/{id}.json`.
