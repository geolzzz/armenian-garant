"""B6: every sphere of the FAQ tree is divided into topics; "Other questions" holds at most 10%."""
import json
import re
import unittest
from pathlib import Path

from scripts.faq.build_tree import title_ok

TREE = Path(__file__).resolve().parents[2] / "faq" / "tree.json"


def count(n):
    return len(n.get("questions", [])) + sum(count(c) for c in n.get("children", []))


class Tree(unittest.TestCase):
    def setUp(self):
        self.tree = json.loads(TREE.read_text("utf-8"))

    def test_other_at_most_ten_percent(self):
        for s in self.tree["spheres"]:
            total = count(s)
            other = sum(count(c) for c in s["children"] if c["title"]["ru"] == "Другие вопросы")
            self.assertLessEqual(other, 0.10 * total, f"{s['id']}: {other} of {total} in Other questions")
            if total >= 10:
                self.assertGreaterEqual(len(s["children"]), 3, s["id"])

    def test_each_question_once(self):
        seen = []

        def walk(n):
            seen.extend(n.get("questions", []))
            for c in n.get("children", []):
                walk(c)
        for s in self.tree["spheres"]:
            walk(s)
        self.assertEqual(len(seen), len(set(seen)))
        self.assertEqual(len(seen), self.tree["questions"])

    def test_titles_in_their_script(self):
        def walk(n):
            yield n
            for c in n.get("children", []):
                yield from walk(c)
        for s in self.tree["spheres"]:
            for n in walk(s):
                self.assertTrue(title_ok(n["title"]), f"{n['id']}: {n['title']}")

    def test_title_check(self):
        self.assertFalse(title_ok({"hy": "Ժամանակավոր վ�նջ", "ru": "ВНЖ", "en": "Permit"}))
        self.assertFalse(title_ok({"hy": "ներդրումային імմիգրացիա", "ru": "Инвестиции", "en": "Investment"}))
        self.assertTrue(title_ok({"hy": "Վիզա, մուտք և գրանցում", "ru": "Виза, въезд", "en": "Visa, entry"}))


if __name__ == "__main__":
    unittest.main()
