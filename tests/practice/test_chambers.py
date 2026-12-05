"""fix-review-01, A3: the chamber comes from the header of the decision.
Run: python3 -m unittest tests.practice.test_chambers
"""
import unittest

from scripts.practice.chambers import from_case_number, from_header, resolve

HEAD_1270 = ("ՈՐՈՇՈՒՄ ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ ԱՆՈՒՆԻՑ Հայաստանի Հանրապետության վճռաբեկ դատարանի քաղաքացիական և\n"
             "վարչական պալատը (այսուհետ՝ Վճռաբեկ դատարան) հետևյալ կազմով՝")


class Chambers(unittest.TestCase):
    def test_line_break_inside_the_name(self):
        # ՍնԴ/0276/04/19: the old rule matched only "վարչական պալատ" and said "administrative".
        self.assertEqual(from_header(HEAD_1270), "civil_admin")
        self.assertEqual(resolve(HEAD_1270, "ՍնԴ/0276/04/19", "2021-01-27")[0], "civil_admin")

    def test_chambers_after_2022(self):
        self.assertEqual(from_header("Հայաստանի Հանրապետության վճռաբեկ դատարանի վարչական պալատը (այսուհետ՝ Վճռաբեկ դատարան)"), "administrative")
        self.assertEqual(from_header("Հայաստանի Հանրապետության վճռաբեկ դատարանի քաղաքացիական պալատը (այսուհետ` Վճռաբեկ դատարան)"), "civil")
        self.assertEqual(from_header("12 հունիսի 2023 թվական քաղաք Երևան ՀՀ վճռաբեկ դատարանի հակակոռուպցիոն պալատի կոռուպցիոն "
                                     "հանցագործությունների գործերով"), "anticorruption")

    def test_a_mention_is_not_a_header(self):
        # The Anti-Corruption Committee as a party, a precedent of another chamber quoted in the text.
        text = ("ՀՀ Վճռաբեկ դատարանի քրեական պալատը (այսուհետ՝ Վճռաբեկ դատարան) ... ՀՀ հակակոռուպցիոն կոմիտեի քննչական "
                "... ՀՀ վճռաբեկ դատարանի քաղաքացիական պալատի 25.11.2008 թվականի որոշումը")
        self.assertEqual(from_header(text), "criminal")
        self.assertIsNone(from_header("ՀՀ վճռաբեկ դատարանի քաղաքացիական պալատի 25.11.2008 թվականի որոշմամբ"))

    def test_no_text_case_number_and_date(self):
        self.assertEqual(from_case_number("ԵԿԴ/2113/02/10", "2011-05-01"), "civil_admin")
        self.assertEqual(from_case_number("ԵԴ/36723/02/21", "2024-09-25"), "civil")
        self.assertEqual(from_case_number("ՎԴ/1075/05/22", "2026-04-27"), "administrative")
        self.assertEqual(from_case_number("ԵԿԴ/0211/01/10", "2011-07-13"), "criminal")
        self.assertEqual(resolve("", "ՎԴ/1075/05/22", "2026-04-27"), ("administrative", "case_number"))


if __name__ == "__main__":
    unittest.main()
