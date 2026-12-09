"""A1/A2: no published editorial answer has a field in another language."""
import json
import unittest
from pathlib import Path

from scripts.common.lang import wrong_fields

PUB = Path(__file__).resolve().parents[2] / "public" / "data" / "faq" / "answers"


class PublishedLanguage(unittest.TestCase):
    def test_every_field_in_its_language(self):
        bad = {}
        for p in PUB.glob("*.json"):
            d = json.loads(p.read_text("utf-8"))
            w = wrong_fields(d, ["short_answer", "full_answer", "steps", "caveats"])
            if w:
                bad[p.stem] = w
        self.assertEqual(bad, {})

    def test_published_have_both_checks(self):
        for p in PUB.glob("*.json"):
            d = json.loads(p.read_text("utf-8"))
            self.assertIn(d["status"], ("auto_verified", "lawyer_approved"), p.stem)
            if d["status"] == "auto_verified":
                self.assertTrue((d.get("checks") or {}).get("footnotes"), f"{p.stem}: footnotes not checked")


if __name__ == "__main__":
    unittest.main()
