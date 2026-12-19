"""中金所股指期货日历和合约切换，全部使用离线样本。"""
import unittest
from datetime import date

import futures_calendar as cal


class FuturesCalendarTest(unittest.TestCase):
    def test_sessions_include_boundaries_not_working_weekends(self):
        # 2027 年春节前后调休上班的两个周日仍然休市。
        self.assertFalse(cal.is_session("2027-01-31"))
        self.assertFalse(cal.is_session("2027-02-14"))
        self.assertEqual(cal.generate_calendar("2027-02-04", "2027-02-15")["days"],
                         ["2027-02-04", "2027-02-15"])
        self.assertEqual(cal.generate_calendar("2026-10-01", "2026-10-07"),
                         {"days": [], "expiries": {}})
        self.assertEqual(cal.next_session("2025-09-30"), "2025-10-09")
        self.assertEqual(cal.next_session("2020-01-23"), "2020-02-03")

    def test_exchange_postponements(self):
        # 中金所发〔2026〕5、32 号分别公布 2602 和 2606 的实际交割。
        for suffix, holiday, last in [
            ("2402", "2024-02-16", "2024-02-19"),
            ("2602", "2026-02-20", "2026-02-24"),
            ("2606", "2026-06-19", "2026-06-22"),
        ]:
            with self.subTest(suffix=suffix):
                self.assertFalse(cal.is_session(holiday))
                self.assertEqual(cal.expiry(suffix), last)
                self.assertEqual(cal.contracts(holiday)[0], suffix)
                self.assertEqual(cal.contracts(last)[0], suffix)
                self.assertNotIn(suffix, cal.contracts(cal.next_session(last)))

    def test_roll_on_listing_date_including_year_change(self):
        # 中金所发〔2026〕61 号明确 IF、IC、IM 的 2702 于 12 月 21 日上市。
        before = ["2612", "2701", "2703", "2706"]
        after = ["2701", "2702", "2703", "2706"]
        self.assertEqual(cal.contracts("2026-12-18"), before)
        self.assertEqual(cal.contracts("2026-12-19"), before)
        self.assertEqual(cal.contracts("2026-12-21"), after)
        self.assertEqual(cal.contracts("2027-01-04"), after)
        self.assertEqual(cal.generate_calendar("2026-12-18", "2026-12-21"), {
            "days": ["2026-12-18", "2026-12-21"],
            "expiries": {"2612": "2026-12-18", "2701": "2027-01-15", "2702": "2027-02-19",
                         "2703": "2027-03-19", "2706": "2027-06-18"},
        })

    def test_quarters_do_not_repeat_near_months(self):
        self.assertEqual(cal.contracts("2010-04-19"), ["1005", "1006", "1009", "1012"])
        self.assertEqual(cal.contracts("2026-02-24"), ["2602", "2603", "2606", "2609"])
        self.assertEqual(cal.contracts("2026-02-25"), ["2603", "2604", "2606", "2609"])
        self.assertEqual(cal.contracts("2026-06-23"), ["2607", "2608", "2609", "2612"])
        self.assertEqual(cal.contracts("2026-11-20"), ["2611", "2612", "2703", "2706"])

    def test_calendar_coverage_and_estimated_expiry(self):
        self.assertTrue(cal.is_confirmed("2027-12-31"))
        self.assertFalse(cal.expiry_estimated("2702"))
        self.assertFalse(cal.is_confirmed("2028-01-03"))
        self.assertTrue(cal.expiry_estimated("2801"))
        self.assertEqual(cal.expiry("2801"), "2028-01-21")
        self.assertIn("2801", cal.generate_calendar("2027-12-31", "2027-12-31")["expiries"])
        with self.assertRaises(ValueError):
            cal.is_session("2028-01-03")
        with self.assertRaises(ValueError):
            cal.generate_calendar("2027-12-29", "2028-01-03")

    def test_calendar_invariants(self):
        counts = {2022: 242, 2023: 242, 2024: 242, 2025: 243, 2026: 242, 2027: 243}
        for year, expected in counts.items():
            result = cal.generate_calendar(f"{year}-01-01", f"{year}-12-31")
            self.assertEqual(len(result["days"]), expected)
            for day in result["days"]:
                months = cal.contracts(day)
                self.assertEqual(len(set(months)), 4)
                self.assertEqual(months, sorted(months))
                self.assertTrue(all(int(m[2:]) % 3 == 0 for m in months[2:]))
                self.assertTrue(all(result["expiries"][m] >= day for m in months))
                self.assertLess(date.fromisoformat(day).weekday(), 5)

    def test_invalid_inputs(self):
        for code in ("2600", "2613", "202601", "IF2601", "24a1", "1004", 2703):
            with self.subTest(code=code), self.assertRaises(ValueError):
                cal.expiry(code)
        with self.assertRaises(ValueError):
            cal.contracts("2026-02-29")
        with self.assertRaises(ValueError):
            cal.contracts("20261218")
        with self.assertRaises(ValueError):
            cal.generate_calendar("2026-12-21", "2026-12-18")


if __name__ == "__main__":
    unittest.main()
