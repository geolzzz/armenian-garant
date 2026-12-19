"""Change detection between two snapshots (step 14.2), on small made-up snapshots."""

import json
import tempfile
import unittest
from pathlib import Path

from scripts.monitoring.detect_changes import Spheres, detect, same_text


def art(text, notes=(), status="active", title=""):
    return {"title": title, "status": status, "notes": list(notes), "text": text, "hash": ""}


def act(act_id, articles, editions=(), status="active", base=29):
    return {"base_id": base, "act_id": act_id, "title": "ՔԱՂԱՔԱՑԻԱԿԱՆ ՕՐԵՆՍԳԻՐՔ", "number": "ՀՕ-239", "type": "code",
            "status": status, "dates": {"adopted": "1998-05-05", "lost_force": None}, "edition_date": None,
            "edition_valid": {"from": "2026-01-01", "to": None}, "editions": list(editions), "texts": True,
            "articles": articles}


ED1 = {"date": "2026-01-01", "changing_act": "01.01.2026, ՀՕ-1-Ն", "changing_act_id": 1, "consolidated_id": 100}
ED2 = {"date": "2026-11-12", "changing_act": "12.11.2026, ՀՕ-468-Ն", "changing_act_id": 2, "consolidated_id": 200}
LATER = "(15-րդ հոդվածն ուժի մեջ է մտնում 2027 թվականի հունվարի 1-ից` 12.11.2026 ՀՕ-468-Ն)"


class Detect(unittest.TestCase):
    def setUp(self):
        tmp = Path(tempfile.mkdtemp()) / "topics.json"
        tmp.write_text(json.dumps({"spheres": [
            {"id": "contracts", "acts": [{"base_id": 29, "articles": None}]},
            {"id": "property", "acts": [{"base_id": 29, "articles": ["16"]}]},
        ]}), "utf-8")
        self.spheres = Spheres(tmp)

    def snap(self, day, a):
        return {"date": day, "acts": {"29": a}, "decisions": {}}

    def test_spaces_and_quotes_are_not_amendments(self):
        self.assertTrue(same_text("բառ :  «տեքստ»", "բառ: \"տեքստ\""))
        self.assertFalse(same_text("10 տոկոս", "12 տոկոս"))

    def test_spheres_whole_act_and_chapters(self):
        self.assertEqual(self.spheres.of(29, ["15"]), ["contracts"])
        self.assertEqual(self.spheres.of(29, ["16"]), ["contracts", "property"])
        self.assertEqual(self.spheres.of(999), [])

    def test_new_edition_lists_changed_articles(self):
        old = act(100, {"15": art("10 տոկոս"), "16": art("ա"), "17": art("բ")}, [ED1])
        new = act(200, {"15": art("12 տոկոս"), "16": art("ա "), "17": art("", status="repealed"),
                        "17.1": art("նոր")}, [ED1, ED2])
        items = detect(self.snap("2026-06-01", old), self.snap("2026-12-03", new), self.spheres)
        amended = [i for i in items if i["kind"] == "amended"]
        self.assertEqual(len(amended), 1)
        changes = {a["number"]: a["change"] for a in amended[0]["articles"]}
        self.assertEqual(changes, {"15": "amended", "17": "repealed", "17.1": "added"})
        self.assertEqual(amended[0]["changing_acts"], ["12.11.2026, ՀՕ-468-Ն"])
        self.assertEqual(amended[0]["from_act_id"], 100)

    def test_same_edition_no_change(self):
        a = act(100, {"15": art("10 տոկոս")}, [ED1])
        self.assertEqual(detect(self.snap("2026-06-01", a), self.snap("2026-12-03", a), self.spheres), [])

    def test_coming_into_force_once_per_article_and_day(self):
        old = act(100, {"15": art("x")}, [ED1])
        new = act(200, {"15": art("x", notes=[LATER, LATER.replace("ՀՕ-468-Ն", "ՀՕ-470-Ն")])}, [ED1, ED2])
        items = [i for i in detect(self.snap("2026-06-01", old), self.snap("2026-12-03", new), self.spheres)
                 if i["kind"] == "in_force_soon"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["date"], "2027-01-01")
        self.assertEqual(len(items[0]["changing_acts"]), 2)
        self.assertEqual([a["number"] for a in items[0]["articles"]], ["15"])
        self.assertEqual(len({i["id"] for i in items}), len(items))

    def test_coming_into_force_grouped_by_act_and_day(self):
        old = act(100, {"15": art("x"), "16": art("y")}, [ED1])
        new = act(200, {"15": art("x", notes=[LATER]), "16": art("y", notes=[LATER.replace("15-րդ", "16-րդ")])},
                  [ED1, ED2])
        items = [i for i in detect(self.snap("2026-06-01", old), self.snap("2026-12-03", new), self.spheres)
                 if i["kind"] == "in_force_soon"]
        self.assertEqual(len(items), 1)
        self.assertEqual([a["number"] for a in items[0]["articles"]], ["15", "16"])
        self.assertEqual(items[0]["spheres"], ["contracts", "property"])

    def test_plain_description(self):
        from scripts.monitoring.detect_changes import plain
        d = plain({"articles": [{"number": "15", "change": "amended"}, {"number": "17", "change": "repealed"}],
                   "changing_acts": ["12.11.2026, ՀՕ-468-Ն"]})
        self.assertEqual(d["ru"], "Изменены статьи 15; утратили силу статьи 17.")
        self.assertNotIn("ՀՕ-468", d["hy"])


if __name__ == "__main__":
    unittest.main()


class Passages(unittest.TestCase):
    def test_changed_place_deep_in_a_long_article_is_sent(self):
        from scripts.monitoring.detect_changes import passages
        o = "ա " * 2000 + "հինգ տոկոս " + "ե " * 2000
        n = "ա " * 2000 + "յոթ տոկոս " + "ե " * 2000
        po, pn = passages(o, n)
        self.assertIn("հինգ", po)
        self.assertIn("յոթ", pn)
        self.assertLess(len(pn), 1600)

    def test_notes_that_deny_the_change_are_rejected(self):
        from scripts.monitoring.detect_changes import NO_CHANGE
        for s in ("Статья 29 была изменена, однако текст остался прежним.", "The old and new texts are identical.",
                  "Тексты идентичны, существенных изменений нет."):
            self.assertTrue(NO_CHANGE.search(s), s)
        self.assertFalse(NO_CHANGE.search("Добавлена статья о родительском часе."))


class SummaryText(unittest.TestCase):
    def test_same_rule_as_the_site(self):
        from scripts.monitoring.summary_text import render
        self.assertEqual(render("Статья [[9:art106]] дополнена", "ru"), "Статья 106 дополнена")
        self.assertEqual(render("Статьи 21 [[9:art21]] и 23 [[9:art23]] вводят", "ru"), "Статьи 21 и 23 вводят")
        self.assertEqual(render("Article 5 ([[9:art5]]) now", "en"), "Article 5 now")
        self.assertEqual(render("Изменена [[9:art7]].", "ru"), "Изменена ст. 7.")
        self.assertEqual(render("статьи [[9:art205]] и [[9:art207]] утратили", "ru"), "статьи 205 и 207 утратили")
        self.assertEqual(render("Изменена [[9:art7]].", "ru", lambda a, n, s: f"[{s}](/acts/{a}#art-{n})"),
                         "Изменена [ст. 7](/acts/9#art-7).")
