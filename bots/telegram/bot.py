"""Telegram bot of the monitoring service (step 14.4).

    TELEGRAM_BOT_TOKEN=... SITE_URL=https://... python3 -m bots.telegram.bot poll     # answer commands
    python3 -m bots.telegram.bot digest      # daily: what the subscriptions caught since the last digest
    python3 -m bots.telegram.bot urgent      # hourly: provisions that start or stop within a day

Commands: /start (language, then spheres), /topics, /follow <link>, /unfollow <link>, /list,
/pause, /resume, /language, /help. A link is the site's link to an act or an article
(…/acts/233594#art-15) or a norm address (233594:art15); it is kept by base act id, so it survives
the next edition. Changes come from public/data/monitoring/changes.json (detect_changes.py);
which of them reach a reader is decided by subscriptions.match_of, the rule of the site.

The bot never publishes on its own beyond answering a reader and sending what the reader
subscribed to. The token is read from the environment only and never logged.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

from bots.telegram.subscriptions import Store, follows_any, match_of, norm_key
from scripts.monitoring.spheres import SPHERES
from scripts.changes.cards import card_lines
from scripts.monitoring.summary_text import render

REPO = Path(__file__).resolve().parents[2]
CHANGES = REPO / "public" / "data" / "monitoring" / "changes.json"
TITLES = REPO / "public" / "data" / "titles.json"
ACTS = REPO / "public" / "data" / "acts"
MESSAGES = json.loads((Path(__file__).parent / "messages.json").read_text("utf-8"))
LANGS = {"hy": "Հայերեն", "ru": "Русский", "en": "English"}
SPHERE_TITLE = {i: {"hy": hy, "ru": ru, "en": en} for i, hy, ru, en in SPHERES}
DIGEST_MAX = 10
LINK = re.compile(r"/acts/(\d+)(?:[^#\s]*#art-([\w.\-]+))?|^(\d+)(?::art([\w.\-]+))?$")
LABEL = {"hy": "հոդված", "ru": "ст.", "en": "Art."}


def site() -> str:
    return os.environ.get("SITE_URL", "http://localhost:3000").rstrip("/")


class Telegram:
    """The Bot API over HTTPS. Tests use a fake with the same three methods."""

    def __init__(self, token: str):
        self.base = f"https://api.telegram.org/bot{token}/"

    def _call(self, method: str, **params):
        req = urllib.request.Request(self.base + method, data=json.dumps(params).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=70) as r:
            return json.loads(r.read())["result"]

    def updates(self, offset: int | None) -> list[dict]:
        return self._call("getUpdates", offset=offset, timeout=50, allowed_updates=["message", "callback_query"])

    def send(self, chat_id: int, text: str, buttons: list[list[dict]] | None = None) -> None:
        extra = {"reply_markup": {"inline_keyboard": buttons}} if buttons else {}
        self._call("sendMessage", chat_id=chat_id, text=text, disable_web_page_preview=True, **extra)

    def answer(self, callback_id: str) -> None:
        self._call("answerCallbackQuery", callback_query_id=callback_id)


class Acts:
    """Act ids of the working set: any edition or translation id -> base id and title."""

    def __init__(self):
        self.base: dict[int, int] = {}
        self.current: dict[int, int] = {}
        for p in ACTS.glob("*.json"):
            a = json.loads(p.read_text("utf-8"))
            b = a.get("base_id") or a["arlis_id"]
            self.base[a["arlis_id"]] = b
            if a["lang"] == "hy":
                self.current[b] = a["arlis_id"]
                for e in a.get("editions") or []:
                    if e.get("consolidated_id"):
                        self.base.setdefault(e["consolidated_id"], b)
            if a.get("original_id"):
                self.base.setdefault(a["original_id"], b)
        self.titles = json.loads(TITLES.read_text("utf-8")).get("titles", {}) if TITLES.exists() else {}

    def title(self, base: int, lang: str, fallback: str = "") -> str:
        t = self.titles.get(str(self.current.get(base, base))) or {}
        return t.get(lang) or t.get("hy") or fallback or str(base)


def parse_link(text: str) -> tuple[int, str | None] | None:
    m = LINK.search(text.strip())
    if not m:
        return None
    return (int(m[1]), m[2]) if m[1] else (int(m[3]), m[4])


class Bot:
    def __init__(self, transport, store: Store | None = None, acts: Acts | None = None):
        self.tg, self.store, self.acts = transport, store or Store(), acts or Acts()

    def t(self, chat: dict, key: str, **kw) -> str:
        return MESSAGES[chat["lang"]][key].format(**kw)

    # --- keyboards ---------------------------------------------------------------------------

    def lang_buttons(self):
        return [[{"text": name, "callback_data": f"lang:{code}"} for code, name in LANGS.items()]]

    def sphere_buttons(self, chat: dict):
        rows, row = [], []
        for sid, title in SPHERE_TITLE.items():
            mark = "✓ " if sid in chat["spheres"] else ""
            row.append({"text": mark + title[chat["lang"]], "callback_data": f"sphere:{sid}"})
            if len(row) == 2:
                rows.append(row)
                row = []
        if row:
            rows.append(row)
        rows.append([{"text": self.t(chat, "done"), "callback_data": "done"}])
        return rows

    # --- handling ----------------------------------------------------------------------------

    def handle(self, update: dict) -> None:
        if "callback_query" in update:
            q = update["callback_query"]
            self.on_button(q["message"]["chat"]["id"], q.get("data") or "")
            self.tg.answer(q["id"])
        elif "message" in update and (update["message"].get("text") or "").startswith("/"):
            m = update["message"]
            self.on_command(m["chat"]["id"], m["text"])
        self.store.save()

    def on_button(self, chat_id: int, data: str) -> None:
        chat = self.store.chat(chat_id)
        kind, _, value = data.partition(":")
        if kind == "lang" and value in LANGS:
            first = not follows_any(chat)
            chat["lang"] = value
            self.tg.send(chat_id, self.t(chat, "welcome" if first else "topics"), self.sphere_buttons(chat))
        elif kind == "sphere" and value in SPHERE_TITLE:
            chat["spheres"] = ([s for s in chat["spheres"] if s != value] if value in chat["spheres"]
                               else chat["spheres"] + [value])
            self.tg.send(chat_id, self.t(chat, "topics"), self.sphere_buttons(chat))
        elif kind == "done":
            self.tg.send(chat_id, self.t(chat, "saved"))

    def on_command(self, chat_id: int, text: str) -> None:
        chat = self.store.chat(chat_id)
        cmd, _, arg = text.strip().partition(" ")
        cmd = cmd.split("@")[0].lower()
        if cmd in ("/start", "/language"):
            self.tg.send(chat_id, "\n".join(m["choose_lang"] for m in MESSAGES.values()), self.lang_buttons())
        elif cmd == "/topics":
            self.tg.send(chat_id, self.t(chat, "topics"), self.sphere_buttons(chat))
        elif cmd in ("/follow", "/unfollow"):
            self.follow(chat_id, chat, arg, cmd == "/follow")
        elif cmd == "/pause":
            chat["paused"] = True
            self.tg.send(chat_id, self.t(chat, "paused"))
        elif cmd == "/resume":
            chat["paused"] = False
            self.tg.send(chat_id, self.t(chat, "resumed"))
        elif cmd == "/list":
            self.tg.send(chat_id, self.listing(chat))
        elif cmd == "/help":
            self.tg.send(chat_id, self.t(chat, "help"))
        else:
            self.tg.send(chat_id, self.t(chat, "unknown_command"))

    def follow(self, chat_id: int, chat: dict, arg: str, on: bool) -> None:
        if not arg.strip():
            self.tg.send(chat_id, self.t(chat, "follow_usage", example=f"{site()}/{chat['lang']}/acts/233594#art-15"))
            return
        link = parse_link(arg)
        if not link:
            self.tg.send(chat_id, self.t(chat, "follow_bad"))
            return
        act_id, article = link
        base = self.acts.base.get(act_id)
        if base is None:
            self.tg.send(chat_id, self.t(chat, "follow_unknown"))
            return
        title = self.acts.title(base, chat["lang"])
        if article:
            key, field = norm_key(base, article), "norms"
            what = f"{title}, {LABEL[chat['lang']]} {article}"
        else:
            key, field, what = base, "acts", title
        if on:
            if key not in chat[field]:
                chat[field].append(key)
            msg = (self.t(chat, "followed_norm", title=title, article=article) if article
                   else self.t(chat, "followed_act", title=title))
        else:
            chat[field] = [x for x in chat[field] if x != key]
            msg = self.t(chat, "unfollowed", what=what)
        self.tg.send(chat_id, msg)

    def listing(self, chat: dict) -> str:
        if not follows_any(chat):
            return self.t(chat, "list_empty")
        lang, none = chat["lang"], self.t(chat, "none")
        norms = []
        for k in chat["norms"]:
            b, _, a = k.partition(":art")
            norms.append(f"{self.acts.title(int(b), lang)}, {LABEL[lang]} {a}")
        return self.t(chat, "list",
                      spheres=", ".join(SPHERE_TITLE[s][lang] for s in chat["spheres"] if s in SPHERE_TITLE) or none,
                      acts="; ".join(self.acts.title(b, lang) for b in chat["acts"]) or none,
                      norms="; ".join(norms) or none)

    # --- sending changes ---------------------------------------------------------------------

    def line(self, chat: dict, it: dict) -> str:
        lang = chat["lang"]
        head = f"{it['date'][8:10]}.{it['date'][5:7]}.{it['date'][:4]} · {self.t(chat, 'kind_' + it['kind'])}"
        if it["kind"] == "decision":
            name = it.get("case_number") or it.get("decision_id")
            url = f"{site()}/{lang}/practice/{it['decision_id']}"
        else:
            name = self.acts.title(it["base_id"], lang, it.get("title") or "")
            url = f"{site()}/{lang}/acts/{it['act_id']}"
        out = [head, name]
        summary = (it.get("summary") or {}).get(lang)
        if summary:
            out.append(render(summary, lang)[:600])
        if it["kind"] == "amended":  # step 18: what changed in plain words, most important first
            out += [x[:400] for x in card_lines(it["act_id"], lang)]
        arts = [a["number"] for a in it.get("articles") or []]
        if arts and it["kind"] != "decision":
            out.append(f"{self.t(chat, 'articles' if len(arts) > 1 else 'article')}: {', '.join(arts[:12])}"
                       + ("…" if len(arts) > 12 else ""))
        out.append(url)
        return "\n".join(out)

    def due(self, chat: dict, items: list[dict], urgent_only: bool) -> list[dict]:
        if chat.get("paused") or not follows_any(chat):
            return []
        sent = set(chat.get("sent") or [])
        return [it for it in items if it["id"] not in sent and (it["urgent"] or not urgent_only)
                and match_of(it, chat)]

    def send_changes(self, urgent_only: bool, items: list[dict] | None = None) -> int:
        if items is None:
            items = json.loads(CHANGES.read_text("utf-8"))["items"]
        items = sorted(items, key=lambda x: (-x["importance"], x["date"]))
        messages = 0
        for chat_id, chat in self.store.data.items():
            mine = self.due(chat, items, urgent_only)
            if not mine:
                continue
            title = self.t(chat, "urgent_title") if urgent_only else self.t(chat, "digest_title", n=len(mine))
            body = [title, *(self.line(chat, it) for it in mine[:DIGEST_MAX])]
            if len(mine) > DIGEST_MAX:
                body.append(self.t(chat, "more", n=len(mine) - DIGEST_MAX,
                                   url=f"{site()}/{chat['lang']}/changes?view=monitor"))
            for text in chunks(body):
                self.tg.send(int(chat_id), text)
                messages += 1
            # The ones beyond DIGEST_MAX are behind the "more" link: they count as sent too.
            self.store.mark_sent(chat_id, [it["id"] for it in mine])
        self.store.save()
        return messages


def chunks(parts: list[str], limit: int = 4000) -> list[str]:
    """Telegram takes up to 4096 characters a message; split between entries."""
    out, cur = [], ""
    for p in parts:
        if cur and len(cur) + 2 + len(p) > limit:
            out.append(cur)
            cur = ""
        cur = f"{cur}\n\n{p}" if cur else p[:limit]
    if cur:
        out.append(cur)
    return out


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "poll"
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        print("TELEGRAM_BOT_TOKEN is not set", file=sys.stderr)
        return 2
    bot = Bot(Telegram(token))
    if mode in ("digest", "urgent"):
        print(f"{mode}: {bot.send_changes(mode == 'urgent')} messages", file=sys.stderr)
        return 0
    offset = None
    while True:
        try:
            for u in bot.tg.updates(offset):
                offset = u["update_id"] + 1
                bot.handle(u)
        except OSError as e:  # network: wait and go on; the token is in the URL, so no details
            print(f"network error: {type(e).__name__}", file=sys.stderr)
            time.sleep(10)


if __name__ == "__main__":
    raise SystemExit(main())
