# Шаг 00. Каркас проекта

Прочитай `CLAUDE.md` и `SOURCES.md`. Создай каркас проекта.

## Сделай

1. Next.js (App Router) + TypeScript + Tailwind, ESLint, Prettier.
2. Структура папок ровно как в `CLAUDE.md`. В `.gitignore`: `data/raw/`, `data/processed/`, `.env.local`.
3. Локализация hy / ru / en (например, next-intl). Переключатель языка в шапке. Армянский по умолчанию.
4. Слой данных `lib/data/` с интерфейсом:
   - `getActList(filters)`, `getAct(arlisId)`, `getArticle(address)`, `getEditions(arlisId)`, `getPractice(address)`, `getFaq(id)`.
   Сейчас реализация читает JSON из `public/data/`. Сделай её так, чтобы позже её можно было заменить реализацией на базе данных без изменений в компонентах.
5. Python-окружение для `scripts/`: `requirements.txt` (requests, httpx, beautifulsoup4, lxml, tqdm и что понадобится дальше), общий модуль `scripts/common/http.py` с лимитом 1 запрос/сек на домен, кэшем в `data/raw/`, повторами при ошибках и User-Agent из переменной окружения.
6. `.env.example` с переменными: `AI_API_KEY`, `AI_MODEL`, `SCRAPER_USER_AGENT`.
7. Пустые страницы-заглушки: главная, `/acts`, `/acts/[id]`, `/search`, `/ask`, `/faq`, `/check`, `/changes`.

## Готово, когда

- `npm run dev` поднимает сайт с заглушками и переключателем языков.
- `python scripts/common/http.py --selftest` проверяет лимит и кэш.
