"""Offline tests. No provider calls or writes to web/."""
import json
import unittest
from datetime import date, datetime, timezone
from unittest.mock import patch

import collect_semis as c


class SemisTests(unittest.TestCase):
    def test_shared_price_calendar_excludes_holidays_and_rejects_missing_sessions(self):
        rows = {"2026-11-25": 100, "2026-11-26": 80, "2026-11-27": 110}
        out = c.trading_prices({"SPX": rows}, {}, "2026-11-29")
        self.assertEqual(list(out["SPX"]), ["2026-11-25", "2026-11-27"])
        with self.assertRaisesRegex(ValueError, "2026-11-27"):
            c.trading_prices({"SPX": rows, "NDX": {"2026-11-25": 1}}, {}, "2026-11-29")
        with self.assertRaisesRegex(ValueError, "2026-11-30"):
            c.trading_prices({"SPX": rows}, {}, "2026-11-30")

    def test_no_partial_week_or_thin_quotes(self):
        rows = """gpu_slug,date,billing_type,reservation_months,provider_median_price,provider_count
nvidia-b200,2026-12-07,ON_DEMAND,,8.5,29
nvidia-b200,2026-12-07,RESERVATION,12,6.2,9
nvidia-h100,2026-12-07,ON_DEMAND,,3.4,2
nvidia-b200,2026-12-14,ON_DEMAND,,8.9,27"""
        self.assertEqual(c.weekly(rows, date(2026,12,17)), {"2026-12-07":{"B200":[8.5,29,6.2,9]}})

    def test_excludes_intraday_quote(self):
        now = datetime(2026,12,17,18,tzinfo=timezone.utc)
        packet = {"meta":{"symbol":"AMD"}, "timestamp":[now.timestamp()-86400, now.timestamp()],
                  "indicators":{"quote":[{"close":[100,101]}]}}
        raw = json.dumps({"chart":{"result":[packet]}})
        self.assertEqual(c.prices(raw, "AMD", now), {"2026-12-16":100})
        with self.assertRaises(ValueError):
            c.prices(raw, "NVDA", now)

    def test_forward_returns_and_nonoverlap(self):
        days = list(range(900))
        x = [100 + d for d in days]
        stats = c.history(x, [100]*len(days), days)
        for h, r in stats.items():
            self.assertEqual(r["similar"], r["base"])
            self.assertEqual(r["edge"], [0,0])
            boundary = days[-1]
            for start, end, v in r["cases"]:
                self.assertEqual(end, boundary)
                self.assertEqual(start, end-h)
                self.assertEqual(v, round(h*100/x[start], 2))
                boundary = start

    def test_no_matching_regime(self):
        days = list(range(300))
        r = c.history([100]*299+[50], [100]*300, days)
        self.assertIsNone(r[20]["similar"])

    def test_earnings(self):
        r,_ = c.estimates("EPS Trend Next Year (2028) Current Estimate 1 2 3 11 "
            "7 Days Ago 1 2 3 11 30 Days Ago 1 2 3 10 90 Days Ago 1 2 3 -- "
            "Up Last 30 Days 1 2 3 4 Down Last 30 Days 1 2 3 1")
        self.assertEqual(r, dict(year="2028",week=0,month=10,quarter=None,breadth=60))

    def test_failure_isolation(self):
        old = c.load(c.PUBLIC)
        old["gpu"]["2026-12-07"]["B200"] = [8.5, 29, 6.2, 9]
        now = datetime.fromisoformat(old["checked"])
        def retrieve(url):
            if url == c.GPU:
                return ("gpu_slug,date,billing_type,reservation_months,provider_median_price,provider_count\n"
                        "nvidia-b200,2026-12-07,ON_DEMAND,,7,3")
            raise TimeoutError()
        with patch("builtins.print"):
            data = c.collect(old, now, retrieve)
        self.assertEqual(data["market"], old["market"])
        self.assertIn("priceNVDA", data["failed"])
        self.assertEqual(data["cta"], old["cta"])
        self.assertIn("priceRUT", data["failed"])
        self.assertEqual(data["gpu"]["2026-12-07"]["B200"], [7, 3, 6.2, 9])
        self.assertEqual(old["gpu"]["2026-12-07"]["B200"], [8.5, 29, 6.2, 9])
        self.assertEqual(len(data["gpu"]), len(old["gpu"]))
        self.assertEqual(data["eps"], old["eps"])

    def test_public_payload_does_not_include_private_inputs(self):
        data = c.load(c.PUBLIC)
        self.assertFalse({"lium","quotes"} & data.keys())
        for row in data["eps"].values():
            self.assertNotIn("values", row)


if __name__ == "__main__":
    unittest.main()
