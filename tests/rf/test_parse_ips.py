"""Parsing of ips.pravo.gov.ru texts (step 16) on a small page in the portal's markup."""

import unittest

from scripts.rf.parse_ips import articles, parse

PAGE = """<html><head><title>Кодекс Российской Федерации от 30.12.2001 № 197-ФЗ от 01.09.2026</title></head><body>
<p class="Z">Трудовой кодекс Российской Федерации</p>
<p class="T">Раздел I. ОБЩИЕ ПОЛОЖЕНИЯ</p>
<p class="H">Глава 1. ОСНОВНЫЕ НАЧАЛА</p>
<p class="H">Статья 19<span class="W9">1</span>. Трудовые отношения</p>
<p>Трудовой договор может быть расторгнут в случаях:</p>
<p>1) ликвидации организации;<span class="mark"> (В редакции Федерального закона <a href="x">от 30.06.2006 № 90-ФЗ</a>)</span></p>
<p>6) грубого нарушения:</p>
<p>а) прогула; (В редакции федеральных законов от 30.06.2006 № 90-ФЗ, от 25.05.2026 № 144-ФЗ)</p>
<p>Испытание не устанавливается для:</p>
<p>беременных женщин;</p>
<p>лиц до восемнадцати лет.</p>
<p class="F">(Абзац с 01.03.2027 в редакции Федерального закона от 26.07.2026 № 246-ФЗ)</p>
<p class="H">Статья 7.</p>
<p class="H">(Статья утратила силу - Федеральный закон от 30.06.2006 № 90-ФЗ)</p>
<p class="H">Статья 196. Общий срок исковой давности</p>
<p>1. Общий срок исковой давности составляет три года.</p>
<p>2. Срок не может превышать десять лет.</p>
<p>Второй абзац пункта 2.</p>
</body></html>"""


class ParseIps(unittest.TestCase):
    def setUp(self):
        self.d = parse(PAGE)
        self.arts = {a["number"]: a for a in articles(self.d["structure"])}

    def test_structure_and_superscript_numbers(self):
        self.assertEqual(self.d["title"], "Трудовой кодекс Российской Федерации")
        self.assertEqual([(n["kind"], n["number"]) for n in self.d["structure"]], [("section", "I")])
        self.assertEqual(set(self.arts), {"19.1", "7", "196"})

    def test_parts_points_subpoints_and_notes(self):
        a = self.arts["19.1"]
        self.assertEqual(len(a["parts"]), 2)
        p1 = a["parts"][0]
        self.assertEqual([p["number"] for p in p1["points"]], ["1", "6"])
        self.assertEqual(p1["points"][0]["text"], "ликвидации организации;")
        self.assertEqual(p1["points"][1]["subpoints"][0], {"number": "а", "text": "прогула;"})
        self.assertEqual(a["parts"][1]["text"], "Испытание не устанавливается для:\nбеременных женщин;\nлиц до восемнадцати лет.")
        self.assertTrue(any("246-ФЗ" in n for n in a["notes"]))
        self.assertTrue(any("144-ФЗ" in n for n in a["notes"]))

    def test_repealed_and_numbered_paragraphs(self):
        self.assertEqual(self.arts["7"]["status"], "repealed")
        b = self.arts["196"]["parts"]
        self.assertEqual([(p["number"], p["numbered"]) for p in b], [("1", True), ("2", True)])
        self.assertEqual(b[1]["text"], "Срок не может превышать десять лет.\nВторой абзац пункта 2.")


if __name__ == "__main__":
    unittest.main()
