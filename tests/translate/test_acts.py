"""AI translation of acts (step 07): the checks a translated article must pass."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import translate_acts as t  # noqa: E402


class Checks(unittest.TestCase):
    def test_script(self):
        self.assertTrue(t.script_ok("Статья 5. Работодатель (HO-239-N)"))
        self.assertFalse(t.script_ok("Статья 5 в случае դեպքում"))  # a phrase left in Armenian
        self.assertFalse(t.script_ok("пенсионный εποπτεία"))  # Greek slipped in
        self.assertFalse(t.script_ok("налог ضريبة"))

    def test_numbers(self):
        self.assertTrue(t.numbers_ok("5-օրյա, 12.07.23", "5-дневный, 12.07.23"))
        self.assertFalse(t.numbers_ok("15 օր", "пятнадцать дней"))

    def test_glossary_rule_per_direction(self):
        # the same rule as usableFor in lib/ai/translate-rules.ts
        self.assertTrue(t.usable({"review": ["en_ai"]}, "ru"))
        self.assertFalse(t.usable({"review": ["en_ai"]}, "en"))
        self.assertFalse(t.usable({"review": ["ru_variants"]}, "ru"))
        self.assertTrue(t.usable({"review": ["ru_variants"]}, "en"))
        self.assertFalse(t.usable({"review": ["not_in_source"]}, "ru"))
        self.assertTrue(t.usable({}, "ru"))
        self.assertFalse(t.usable({"disputed": True}, "ru"))

    def test_subpoint_letters(self):
        # as the official ARLIS translations write them: ա а, բ б, գ в, դ г ... ը и (no з)
        self.assertEqual(t.labels("подпунктами «ա»-«թ1»", "ru"), "подпунктами «а»-«к1»")
        self.assertEqual(t.labels("пунктами «ա-դ» и «ը»", "ru"), "пунктами «а-г» и «и»")
        self.assertEqual(t.labels("text\nը) case", "en"), "text\nh) case")
        self.assertEqual(t.labels("«Գնումների մասին» օրենք", "ru"), "«Գնումների մասին» օրենք")  # a title, not a label
        act = {"structure": [{"kind": "article", "parts": [{"points": [{"subpoints": [{"number": "ը"}]}]}]}]}
        t.relabel(act, "ru")
        self.assertEqual(act["structure"][0]["parts"][0]["points"][0]["subpoints"][0]["number"], "и")

    def test_working_set_has_no_foreign_script_in_translated_articles(self):
        import json
        pub = Path(__file__).resolve().parents[2] / "public" / "data" / "translations"
        for f in pub.glob("*.json"):
            d = json.loads(f.read_text("utf-8"))
            failed = set(d["ai_translation"]["untranslated"])
            for u in t.units_of(d):
                if u["key"] in failed:
                    continue
                for path, text in u["items"]:
                    self.assertTrue(t.script_ok(text), f"{f.name} {path}: {text[:80]}")


if __name__ == "__main__":
    unittest.main()
