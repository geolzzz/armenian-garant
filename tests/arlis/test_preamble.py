"""B2: the header left over from the source file is not shown as the act's text."""
import json
import unittest
from pathlib import Path

from scripts.arlis.preamble import clean_preamble

REPO = Path(__file__).resolve().parents[2]


class CleanPreamble(unittest.TestCase):
    def test_labour_code_header(self):
        pre = ["Բովանդակություն", "ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ ԱՇԽԱՏԱՆՔԱՅԻՆ", "Օ Ր Ե Ն Ս Գ Ի Ր Ք",
               "Ընդունված է 2004 թվականի նոյեմբերի 9-ին"]
        kept, removed = clean_preamble(pre, "ՀՀ ԱՇԽԱՏԱՆՔԱՅԻՆ ՕՐԵՆՍԳԻՐՔ", [])
        self.assertEqual(kept, [])
        self.assertEqual([r["why"] for r in removed], ["contents", "header", "header", "adopted"])

    def test_real_preamble_and_notes_stay(self):
        text = ("Սույն օրենքը սահմանում է աշխատանքային հարաբերությունների կարգավորման սկզբունքները "
                "և երաշխավորում է աշխատողների իրավունքները։")
        pre = ["ЗАКОН", "РЕСПУБЛИКИ АРМЕНИЯ", "(Закон отредактирован в соответствии", "с HO-67-N от 2010)", text]
        kept, removed = clean_preamble(pre, "ЗАКОН РА О ТРУДЕ", [])
        self.assertIn(text, kept)
        self.assertIn("с HO-67-N от 2010)", kept)
        self.assertEqual(len(removed), 2)

    def test_spaced_russian_header(self):
        kept, removed = clean_preamble(["З А К О Н", "Р Е С П У Б Л И К И  А Р М Е Н И Я", "Принят 9 ноября 2004 года"],
                                       "ЗАКОН РА О ТРУДЕ", [])
        self.assertEqual(kept, [])
        self.assertEqual(len(removed), 3)

    def test_long_lines_never_touched(self):
        long = "ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ " * 12
        kept, _ = clean_preamble([long], "ՀՀ ՕՐԵՆՔԸ", [])
        self.assertEqual(kept, [long])

    def test_heading_copy_removed_only_when_structure_has_it(self):
        st = [{"kind": "chapter", "number": "1", "title": "ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ", "children": []}]
        kept, removed = clean_preamble(["ԳԼՈՒԽ 1", "ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ"], "ՀՀ ՕՐԵՆՔԸ", st)
        self.assertEqual(kept, [])
        kept, _ = clean_preamble(["ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ"], "ՀՀ ՕՐԵՆՔԸ", [])
        self.assertEqual(kept, ["ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ"])

    def test_public_acts_clean(self):
        """No act of the working set starts with "Contents" or the bare kind of act."""
        bad = []
        for p in (REPO / "public" / "data" / "acts").glob("*.json"):
            d = json.loads(p.read_text("utf-8"))
            first = (d.get("preamble") or [""])[0].strip()
            if first in ("Բովանդակություն", "Содержание", "Contents") or first.replace(" ", "") in ("ՕՐԵՆՔԸ", "ՕՐԵՆՍԳԻՐՔ"):
                bad.append(p.stem)
        self.assertEqual(bad, [])
        lc = json.loads((REPO / "public" / "data" / "acts" / "227661.json").read_text("utf-8"))
        self.assertEqual(lc["source_header"][0]["text"] if isinstance(lc["source_header"][0], dict) else lc["source_header"][0],
                         "Բովանդակություն")


if __name__ == "__main__":
    unittest.main()
