"""The Telegram bot (step 14.4) on a fake transport: no token, no network."""

import json
import tempfile
import unittest
from pathlib import Path

from bots.telegram.bot import MESSAGES, Bot, chunks, parse_link
from bots.telegram.subscriptions import Store, match_of

CASES = json.loads((Path(__file__).parent / "match_cases.json").read_text("utf-8"))


class Fake:
    def __init__(self):
        self.sent = []

    def send(self, chat_id, text, buttons=None):
        self.sent.append((chat_id, text, buttons))

    def answer(self, callback_id):
        pass

    def updates(self, offset):
        return []


def msg(chat, text):
    return {"update_id": 1, "message": {"chat": {"id": chat}, "text": text}}


def press(chat, data):
    return {"update_id": 1, "callback_query": {"id": "q", "data": data, "message": {"chat": {"id": chat}}}}


class Bot_(unittest.TestCase):
    def setUp(self):
        self.path = Path(tempfile.mkdtemp()) / "subs.json"
        self.tg = Fake()
        self.bot = Bot(self.tg, Store(self.path))

    def test_same_rule_as_the_site(self):
        for c in CASES["cases"]:
            self.assertEqual(match_of(CASES["items"][c["item"]], c["follows"]), c["expect"], c)

    def test_links(self):
        self.assertEqual(parse_link("https://x.am/ru/acts/233594#art-15"), (233594, "15"))
        self.assertEqual(parse_link("http://localhost:3000/hy/acts/233594?tab=text#art-17.1"), (233594, "17.1"))
        self.assertEqual(parse_link("https://x.am/en/acts/233594"), (233594, None))
        self.assertEqual(parse_link("233594:art15"), (233594, "15"))
        self.assertIsNone(parse_link("Civil Code article 15"))

    def test_start_language_spheres(self):
        self.bot.handle(msg(7, "/start"))
        self.assertEqual([b["callback_data"] for b in self.tg.sent[-1][2][0]], ["lang:hy", "lang:ru", "lang:en"])
        self.bot.handle(press(7, "lang:ru"))
        self.assertEqual(self.tg.sent[-1][1], MESSAGES["ru"]["welcome"])
        self.bot.handle(press(7, "sphere:tax"))
        self.bot.handle(press(7, "sphere:labour"))
        self.bot.handle(press(7, "sphere:tax"))
        buttons = [b for row in self.tg.sent[-1][2] for b in row]
        marked = [b["callback_data"] for b in buttons if b["text"].startswith("✓ ")]
        self.assertEqual(marked, ["sphere:labour"])
        stored = json.loads(self.path.read_text("utf-8"))["7"]
        self.assertEqual((stored["lang"], stored["spheres"]), ("ru", ["labour"]))
        self.assertEqual(set(stored), {"lang", "spheres", "acts", "norms", "paused", "sent"})

    def test_follow_norm_by_base_act(self):
        civil = self.bot.acts.base.get(233594)
        self.assertEqual(civil, 29)
        self.bot.handle(press(8, "lang:en"))
        self.bot.handle(msg(8, "/follow https://x.am/en/acts/233594#art-15"))
        self.bot.handle(msg(8, "/follow 233594"))
        chat = self.bot.store.chat(8)
        self.assertEqual((chat["norms"], chat["acts"]), (["29:art15"], [29]))
        self.bot.handle(msg(8, "/unfollow 233594"))
        self.assertEqual(chat["acts"], [])
        self.bot.handle(msg(8, "/follow 1"))
        self.assertEqual(self.tg.sent[-1][1], MESSAGES["en"]["follow_unknown"])
        self.bot.handle(msg(8, "/follow"))
        self.assertIn("/follow", self.tg.sent[-1][1])

    def test_digest_urgent_pause(self):
        items = list(CASES["items"].values())
        chat = self.bot.store.chat(9)
        chat.update(lang="ru", spheres=["traffic"], norms=["29:art15"])
        self.assertEqual(self.bot.send_changes(urgent_only=True, items=items), 1)
        self.assertIn(MESSAGES["ru"]["urgent_title"], self.tg.sent[-1][1])
        self.assertEqual(self.bot.store.chat(9)["sent"], ["n1"])
        self.assertEqual(self.bot.send_changes(urgent_only=False, items=items), 1)
        text = self.tg.sent[-1][1]
        self.assertIn(MESSAGES["ru"]["digest_title"].format(n=1), text)
        self.assertIn("/ru/acts/233594", text)
        self.assertEqual(self.bot.send_changes(urgent_only=False, items=items), 0)  # nothing new
        self.bot.store.chat(10).update(spheres=["tax"], paused=True)
        self.assertEqual(self.bot.send_changes(urgent_only=False, items=items), 0)

    def test_published_feed_and_long_digests(self):
        chat = self.bot.store.chat(11)
        chat.update(lang="hy", spheres=[s for s in ("contracts", "tax", "labour", "property", "public")])
        n = self.bot.send_changes(urgent_only=False)
        for _, text, _ in self.tg.sent:
            self.assertLessEqual(len(text), 4096)
            self.assertNotIn("[[", text)
        self.assertGreaterEqual(n, 0)
        self.assertEqual(chunks(["a" * 3000, "b" * 3000]), ["a" * 3000, "b" * 3000])


if __name__ == "__main__":
    unittest.main()
