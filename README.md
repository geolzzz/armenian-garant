# armenian-garant

Правовая система по законодательству Республики Армения (прототип без базы данных).
Правила проекта — `CLAUDE.md`, источники — `SOURCES.md`, шаги сборки — `prompts/` (см. `prompts/README.md`).

## Запуск

```bash
cp .env.example .env.local   # заполнить AI_API_KEY, AI_MODEL, SCRAPER_USER_AGENT
npm install
npm run dev                  # http://localhost:3000 (hy / ru / en)
```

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
