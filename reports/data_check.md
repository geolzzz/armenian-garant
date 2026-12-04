# Проверка данных (2026-12-04)

Скрипт `scripts/verify/data.py`. Рабочий набор: 78 армянских актов, всего 137 документов с переводами. Запросов к arlis.am: 79 (не чаще 1 в секунду).

| Проверка | Результат |
|---|---|
| Случайные статьи совпадают с arlis.am | 200 из 200 |
| …отличаются, потому что в ARLIS уже новая редакция | 0 |
| …отличаются при той же редакции (ошибка разбора или правка ARLIS) | 0 |
| …нет в текущей редакции на arlis.am | 0 |
| Акты с новой редакцией в ARLIS (обновить) | 0 из 78 |
| Статус «действует / утратил силу» расходится | 0 |
| Акт не открылся на arlis.am | 0 |
| Ссылки в текстах: битые | 28 из 87433 |
| Тексты без source_url или fetched_at | 0 |

## Акты на обновление

Нет: все акты в текущей редакции.

## Расхождения статусов

Нет.

## Статьи, отличающиеся при той же редакции

Нет.

## Ссылки в текстах актов

Проверены ссылки в отрисованном тексте каждого документа (как их видит пользователь).

- within the act: 48577
- another act of the base: 1050
- external (arlis.am and other sites): 37778
- other: 28

Битые ссылки:
- из 108731: `/hy/acts/232729#art-154.6` — no such article/part in the act
- из 108731: `/hy/acts/232729#art-154.6` — no such article/part in the act
- из 138091: `/hy/acts/108722#art-102-p3` — no such article/part in the act
- из 138091: `/hy/acts/108722#art-14.1` — no such article/part in the act
- из 173468: `/hy/acts/173477#art-3-p36` — no such article/part in the act
- из 173468: `/hy/acts/108722#art-83.5` — no such article/part in the act
- из 174379: `/hy/acts/108722#art-16-p2` — no such article/part in the act
- из 174379: `/hy/acts/108722#art-103-p5` — no such article/part in the act
- из 174379: `/hy/acts/108722#art-16-p3` — no such article/part in the act
- из 224823: `/hy/acts/224805#art-3-p36` — no such article/part in the act
- из 224823: `/hy/acts/143723#art-83.5` — no such article/part in the act
- из 227658: `/hy/acts/230455#art-293.1` — no such article/part in the act
- из 229559: `/hy/acts/145778#art-70` — no such article/part in the act
- из 229991: `/hy/acts/143723#art-102-p3` — no such article/part in the act
- из 229991: `/hy/acts/143723#art-14.1` — no such article/part in the act
- из 230026: `/hy/acts/233594#art-19-p5` — no such article/part in the act
- из 230026: `/hy/acts/233594#art-19-p6` — no such article/part in the act
- из 232726: `/hy/acts/230454#art-29-p10` — no such article/part in the act
- из 232726: `/hy/acts/230455#art-156-p4.1` — no such article/part in the act
- из 232726: `/hy/acts/230455#art-156-p4.1` — no such article/part in the act
- из 232726: `/hy/acts/230455#art-156-p4.1` — no such article/part in the act
- из 232726: `/hy/acts/143723#art-16-p2` — no such article/part in the act
- из 232726: `/hy/acts/143723#art-16-p3` — no such article/part in the act
- из 232726: `/hy/acts/143723#art-103-p5` — no such article/part in the act
- из 232726: `/hy/acts/143723#art-16-p3` — no such article/part in the act
- из 234129: `/hy/acts/225396#art-18.1` — no such article/part in the act
- из 234134: `/hy/acts/232965#art-7-p3` — no such article/part in the act
- из 234134: `/hy/acts/232965#art-7-p3` — no such article/part in the act

## Происхождение текстов

- acts: 137 файлов, без source_url/fetched_at: 0
- translations (AI): 28 файлов, без source_url/fetched_at: 0
- court decisions (full text): 91 файлов, без source_url/fetched_at: 0
- court decisions (index): 5453 файлов, без source_url/fetched_at: 0
