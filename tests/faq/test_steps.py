"""Steps of editorial answers: one step per item (fix-review-01, B3).
Run: python3 -m unittest tests.faq.test_steps"""
import json
import re
import unittest
from pathlib import Path

from scripts.faq.generate_answers import split_steps

ANSWERS = Path(__file__).resolve().parents[2] / "faq" / "answers"
GLUED = re.compile(r"(?:^|\s)[1-9][.)]\s+\S")


def tri(hy, ru, en):
    return {"hy": hy, "ru": ru, "en": en}


class SplitSteps(unittest.TestCase):
    def test_numbered_string_is_split_in_all_languages(self):
        s = tri("1. Ա [[1:art1]]։ 2. Բ։ 3. Գ։", "1. А [[1:art1]]. 2. Б. 3. В.", "1. A [[1:art1]]. 2. B. 3. C.")
        out = split_steps([s])
        self.assertEqual(len(out), 3)
        self.assertEqual(out[0]["ru"], "А [[1:art1]].")  # footnote kept, number dropped
        self.assertEqual(out[2]["en"], "C.")

    def test_unnumbered_first_item_and_article_numbers(self):
        s = tri("Դիմել։ 2. Վճարել 14-րդ հոդվածով։ 3. Ստանալ։",
                "Подать заявление. 2. Оплатить по п. 8 ст. 14. 3. Получить карту.",
                "Apply. 2. Pay under Article 14. 3. Receive the card.")
        out = split_steps([s])
        self.assertEqual([x["ru"] for x in out], ["Подать заявление.", "Оплатить по п. 8 ст. 14.", "Получить карту."])

    def test_single_step_untouched(self):
        s = tri("Դիմել ըստ 2. կետի։", "Подать заявление по ст. 2.", "Apply under Art. 2.")
        self.assertEqual(split_steps([s]), [s])


class StoredAnswers(unittest.TestCase):
    def test_no_answer_has_glued_steps(self):
        bad = []
        for p in sorted(ANSWERS.glob("*.json")):
            for s in json.loads(p.read_text("utf-8")).get("steps") or []:
                if any(len(GLUED.findall(s.get(l) or "")) >= 2 for l in ("hy", "ru", "en")):
                    bad.append(p.stem)
                    break
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
