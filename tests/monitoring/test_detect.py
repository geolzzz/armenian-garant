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
        self.assertEqual(len({i["id"] for i in items}), len(items))


if __name__ == "__main__":
    unittest.main()
