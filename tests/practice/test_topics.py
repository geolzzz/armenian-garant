"""B5: every decision has a one-line topic in three languages, marked as automatic."""
import json
import unittest
from pathlib import Path

from scripts.practice.topics import MAX_LEN, clean, valid

INDEX = Path(__file__).resolve().parents[2] / "public" / "data" / "practice" / "index.json"


class Rules(unittest.TestCase):
    def test_cut_at_a_word(self):
        s = clean("Восстановление срока на обжалование " * 6)
        self.assertLessEqual(len(s), MAX_LEN)
        self.assertTrue(s.endswith("…"))
        self.assertNotIn("обжаловани…", s)

    def test_script_check(self):
        self.assertFalse(valid("hy", "Պետության հայցի վաղեմության ժամկետի սկիզբը՝ دادախազի իմանալը"))
        self.assertFalse(valid("hy", "Կոլեկտիվ պայմանագրեր և пенсионный возраст работников"))
        self.assertTrue(valid("hy", "Վճռաբեկ վերանայում նոր երևան եկած հանգամանքներով"))
        self.assertTrue(valid("ru", "Восстановление срока на обжалование в административном деле"))
        self.assertFalse(valid("en", "short"))


class Index(unittest.TestCase):
    def setUp(self):
        self.items = json.loads(INDEX.read_text("utf-8"))

    def test_topics(self):
        no_topic = [d for d in self.items if not (d.get("topic_ru") or d.get("title"))]
        # only decisions that have nothing to take a topic from: no readable text (the court site
        # has no file, or a file nobody can read) and no norms (see reports/fix-review-01.md)
        self.assertLessEqual(len(no_topic), 160, f"{len(no_topic)} decisions without a topic")
        processed = INDEX.parents[3] / "data" / "processed" / "practice"
        if processed.exists():  # the full data is not in git; checked where it is
            for d in no_topic:
                court = "cassation" if d["id"].startswith("cass-") else "concourt"
                src = json.loads((processed / court / f"{d['id'].split('-', 1)[1]}.json").read_text("utf-8"))
                letters = sum(1 for p in src.get("paragraphs") or [] for c in p if c.isalpha())
                self.assertTrue(letters < 200 and not src.get("norms"), f"{d['id']} has text or norms")
        for d in self.items:
            for k in ("topic_hy", "topic_ru", "topic_en"):
                if d.get(k):
                    self.assertLessEqual(len(d[k]), MAX_LEN, d["id"])
            if d.get("topic_ru") and not d.get("title"):
                self.assertIn(d.get("topic_auto"), ("ai", "norm"), d["id"])

    def test_most_topics_from_ai(self):
        ai = sum(1 for d in self.items if d.get("topic_auto") == "ai")
        with_text = sum(1 for d in self.items if d.get("topic_auto"))
        self.assertGreaterEqual(ai, 0.8 * with_text, f"AI topics {ai} of {with_text}")


if __name__ == "__main__":
    unittest.main()
