# Мониторинг изменений (шаг 14)

Что делает: раз в день сравнивает базу с предыдущим снимком и сообщает, что изменилось — новые
редакции актов (какие статьи изменены, добавлены, утратили силу), нормы, которые скоро вступают в
силу или утрачивают её, новые решения судов. Изменения раскладываются по сферам практики; читатель
подписывается на сферу, акт или отдельную статью.

## Как устроено

| Шаг | Что | Где |
|---|---|---|
| 1 | Сферы: модель относит каждый акт (для кодексов — и главы) к сферам по его предмету; редактор правит | `scripts/monitoring/build_topics.py` → `lib/monitoring/topics.json`, правки — `lib/monitoring/topics_edits.json` |
| 2 | Снимок базы на дату: редакция в силе, тексты статей, решения судов | `scripts/monitoring/snapshot.py` → `data/monitoring/snapshots/{дата}.json` (не в git) |
| 3 | Сравнение двух снимков, описания изменений | `scripts/monitoring/detect_changes.py` → `public/data/monitoring/changes.json` |
| 4 | Лента на сайте: вкладка «Мониторинг» на `/changes`, блок «Изменения по вашим подпискам» на главной, кнопки «Следить» | `components/monitoring/`, правило подписки — `lib/monitoring/match.ts` |
| 5 | Telegram-бот | `bots/telegram/` |
| 6 | Черновики поста для канала (hy, ru) | `scripts/monitoring/channel_post.py` → `data/channel_drafts/` (не в git) |

Подписка хранится по `base_id` (акт как таковой, а не редакция), норма — как `{base_id}:art{N}`,
поэтому подписка переживает новую редакцию. На сайте подписки лежат в браузере (localStorage), в
боте — в `data/bot/subscriptions.json` (только id чата, язык и подписки; без имён и текстов).

Описание изменения пишет модель; оно показывается, только если прошло проверку: ссылка на норму
стоит маркером `[[act_id:artN]]` и указывает на изменённую статью, все числа есть в текстах статей,
язык верный. Иначе показывается простое описание («изменены статьи …»). Описания модели помечены
на сайте как написанные ИИ.

## Ежедневный запуск

```bash
python3 -m scripts.monitoring.snapshot
```

```bash
NVIDIA_API_KEY=... LLM_MODEL=nvidia/nemotron-3-ultra-550b-a55b python3 -m scripts.monitoring.detect_changes data/monitoring/snapshots/ВЧЕРА.json data/monitoring/snapshots/СЕГОДНЯ.json
```

Снимок прошлой даты: `python3 -m scripts.monitoring.snapshot --date 2026-06-01 --fetch` (недостающие
редакции скачиваются с arlis.am вежливым клиентом). Сферы пересобирать при добавлении актов:
`python3 -m scripts.monitoring.build_topics`.

## Telegram-бот

Нужен токен от @BotFather — его вписывают в окружение сервера сами, не в чат и не в репозиторий.

```bash
TELEGRAM_BOT_TOKEN=... SITE_URL=https://адрес-сайта python3 -m bots.telegram.bot poll
```

```bash
TELEGRAM_BOT_TOKEN=... SITE_URL=https://адрес-сайта python3 -m bots.telegram.bot digest
```

```bash
TELEGRAM_BOT_TOKEN=... SITE_URL=https://адрес-сайта python3 -m bots.telegram.bot urgent
```

`poll` — постоянно отвечает на команды; `digest` — раз в день (после `detect_changes`) присылает
всё, что поймали подписки и что ещё не отправлялось; `urgent` — раз в час, только нормы, которые
вступают в силу или утрачивают её в ближайшие сутки.

Команды: `/start` (язык, затем сферы кнопками), `/topics`, `/follow <ссылка на акт или статью с
сайта>`, `/unfollow <ссылка>`, `/list`, `/pause`, `/resume`, `/language`, `/help`.

Бот и сайт решают «касается ли изменение читателя» по одному правилу; оно проверяется на общих
примерах `tests/monitoring/match_cases.json` в тестах обеих сторон. Бот проверен на поддельном
транспорте (`tests/monitoring/test_bot.py`), с настоящим Telegram ещё не запускался: токена нет.

## Канал

```bash
SITE_URL=https://адрес-сайта python3 -m scripts.monitoring.channel_post --count 5
```

Пишет `data/channel_drafts/{дата}.hy.md` и `.ru.md`: 3–5 самых важных изменений (по одному на
акт), ссылки на нормы. Ничего не публикуется само: редактор читает черновик и публикует вручную.

## Проверки

```bash
python3 -m unittest tests.monitoring.test_detect tests.monitoring.test_bot
```

```bash
node --test --experimental-strip-types tests/monitoring/match.test.ts
```
