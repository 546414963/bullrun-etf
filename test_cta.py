"""No network or provider fixtures required."""
import math
import unittest
from datetime import datetime, timedelta, timezone

import cta_model as m


class CtaTests(unittest.TestCase):
    def test_ewma_uses_simple_returns(self):
        vols = m.volatility(m.changes([100., 110., 88.]))
        self.assertAlmostEqual(vols[1], math.sqrt(.06 * .1**2 * 252))
        self.assertAlmostEqual(vols[2], math.sqrt((.94 * .06 * .1**2 + .06 * .2**2) * 252))

    def test_flat_and_bounds(self):
        r = m.model([100.] * 600, 0)
        self.assertEqual((r["net"], r["rank"], r["regime"]), (0., 50., "flat"))
        self.assertIsNone(r["scale"])
        self.assertEqual(m.position(list(range(1,201)), .01)[:2], (100,2))
        self.assertEqual(m.position(list(range(200,0,-1)), .01)[:2], (-100,2))
        for x in (float("nan"), 0., -1., float("inf")):
            with self.assertRaises(ValueError):
                m.model([100.] * 600 + [x], 0)

    def test_signal_uses_fast_average_not_latest_close(self):
        prices = [90.]*150 + [110.]*49 + [92.]
        net, scale, signals = m.position(prices, .3)
        self.assertEqual(scale, .5)
        self.assertAlmostEqual(signals[-1]["pivot"], sum(prices)/200)
        self.assertLess(signals[-1]["gap"], 0)
        self.assertGreater(signals[-1]["signal"], 0)
        self.assertAlmostEqual(net, .5*sum(w*s["signal"] for w,s in zip((.20,.35,.45),signals)))

    def test_no_lookahead_and_projections(self):
        # Leave enough realized volatility to test changes away from the exposure cap.
        prices = [100 + math.sin(i/19)*5 + math.cos(i/3)*7 for i in range(580)]
        r = m.model(prices, 123)
        self.assertEqual(r["exposure"][:-5], m.model(prices[:-5],123)["exposure"])
        self.assertEqual(r["net"], r["exposure"][-1])
        self.assertAlmostEqual(r["week"], r["net"] - r["exposure"][-6], places=3)
        vol = m.volatility(m.changes(prices))[-1]
        for h in (5,21):
            path = r["scenarios"][str(h)]
            up, flat, down = path["standard"]
            self.assertEqual(up["price"], round(prices[-1]*(1+vol*math.sqrt(h/252)),2))
            self.assertEqual(down["price"], round(prices[-1]*(1-vol*math.sqrt(h/252)),2))
            self.assertEqual(path["custom"][20], flat)
            self.assertNotEqual(flat["delta"], 0)
            self.assertEqual(flat["exposure"], round(m.position(prices + [prices[-1]]*h, vol)[0],4))
            for i, v in enumerate(path["custom"]):
                self.assertEqual(v["move"], i-20)
                self.assertAlmostEqual(v["delta"], v["exposure"]-r["net"], places=3)
                self.assertLessEqual(abs(v["exposure"]), 100)

    def test_ranks_and_nonoverlapping_samples(self):
        self.assertEqual(m.percentile([1,2,3]), 100)
        self.assertEqual(m.percentile([3,2,1]), 0)
        self.assertEqual(m.percentile([1,1,2,2,2]), 75)
        # On the grid 1, 3, 5, 7, only the first two 2-day periods are complete.
        sample = m.evidence([9,10,9,12,8,6,9], [1,10,0,-10,5,6,7], 2, 3)
        self.assertEqual(sample["all"], dict(n=2,win=50,median=-15))
        self.assertEqual(sample["short"], dict(n=1,win=0,median=-50))
        self.assertEqual(sample["long"]["win"], 100)
        self.assertIsNone(sample["flat"]["median"])

    def test_calendar_guards(self):
        now = datetime(2026,12,18,tzinfo=timezone.utc)
        data = {(now.date()-timedelta(days=i)).isoformat(): 100 for i in range(1,2100)}
        quotes = {k: data.copy() for k in m.SYMBOLS}
        with self.assertRaisesRegex(ValueError,"stale"):
            m.build(quotes, now + timedelta(days=7))
        with self.assertRaisesRegex(ValueError,"regressed"):
            m.build(quotes, now, {"date":"2026-12-18"})
        del quotes["RUT"]["2026-12-08"]
        with self.assertRaisesRegex(ValueError,"calendars"):
            m.build(quotes, now)
        for prices in quotes.values():
            prices.pop("2026-12-08",None)
        with self.assertRaisesRegex(ValueError,"lost"):
            m.build(quotes, now, {"date":"2026-12-17", "days":["2026-12-08"]})


if __name__ == "__main__":
    unittest.main()
