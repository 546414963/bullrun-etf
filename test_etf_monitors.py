from pathlib import Path
from datetime import datetime
import sys
import unittest
from unittest.mock import Mock, patch

import etf_broad as broad
import etf_pulse as pulse

sys.path.insert(0, str(Path(__file__).parent / ".github"))
import daily


def archive(name):
    return daily.parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))


class BroadTest(unittest.TestCase):
    def test_product_scope(self):
        for name in ("沪深300ETF华夏", "沪深300指增ETF华宝", "500增强ETF博时", "科创50增强ETF招商", "创业板ETF天弘"):
            self.assertRegex(name, broad.CANDIDATE)
        for name in ("沪深300成长ETF", "中证A500ETF", "创业板50ETF", "科创创业50ETF", "科创综指ETF"):
            self.assertNotRegex(name, broad.CANDIDATE)

    def test_money_and_split(self):
        self.assertEqual(broad.point("510300", "2026-12-18", 100000000, 4, 100000000)[2:], [0,4])
        self.assertEqual(broad.point("510300", "2026-12-18", 80000000, 4, 100000000)[2:], [-.8,3.2])
        self.assertEqual(broad.point("588940", "2026-07-27", 220000000, 2, 100000000)[2:], [.2,2.2])
        self.assertEqual(broad.point("159677", "2026-03-31", 1500, None, 1500)[2:], [0,None])
        with self.assertRaises(ValueError):
            broad.point("159677", "2026-04-01", 1500, None, 1500)

    def test_increment_only_fetches_new_date_and_lists_new_funds(self):
        old = archive(daily.BROAD)
        day = "2099-01-05"
        names = {c:r["name"] for c,r in old["funds"].items() if not r.get("retired")}
        names["159999"] = "创业板ETF测试"
        market = Mock()
        def shares(venue, days):
            self.assertEqual(days,[day])
            return {day:{c:10000000 for c in names if (venue=="sh")==c.startswith("5")}}
        market.shares.side_effect = shares
        market.names.return_value = names
        market.profile.return_value = ("创业板指数",False)
        market.quotes.return_value = {c:2 for c in names}
        market.history.return_value = {day:2}
        updated = broad.collect(old["days"]+[day],old,market)
        market.profile.assert_called_once_with("159999")
        self.assertEqual(updated["funds"]["159999"]["points"][-1],[10000000,2,None,.2])
        self.assertIsNone(updated["funds"]["159999"]["points"][-2])
        self.assertEqual(updated["funds"]["510300"]["points"][:-1],old["funds"]["510300"]["points"])
        self.assertEqual(broad.collect(updated["days"],updated,None),updated)
        with self.assertRaises(ValueError):
            broad.collect(old["days"][1:],old,market)


class PulseTest(unittest.TestCase):
    def test_reject_inconsistent_metadata_before_reusing_archive(self):
        data = archive(daily.PULSE)
        for key, value in (("lookback", 0), ("calibration", 1), ("days", [])):
            with self.subTest(key=key), self.assertRaises(ValueError):
                pulse.validate({**data, key: value})
        codes = list(data["series"])
        codes[-1] = "000000"
        official = {"config": {"codes": codes},
                    "series": {"TOTAL": [{"date": d} for d in data["days"]]}}
        with self.assertRaisesRegex(ValueError, "基金名单"):
            pulse.collect(official, data, None)

    def test_intraday_session(self):
        ticks = ["0930 1.000 1 300"]
        ticks.extend(f"{t} 1.100 2 {1000+i*500}" for i,t in enumerate(pulse.SLOTS))
        ticks.extend(["1300 1.100 2 12500","1530 1.300 2 300000"])
        r = pulse.observed(ticks)
        self.assertEqual(pulse.SLOTS[23:25],["1130","1305"])
        self.assertEqual(r["a"],[1000]+[500]*47)
        self.assertEqual(r["p"],[1000]+[1100]*48)
        with self.assertRaises(KeyError):
            pulse.observed(ticks[0:5]+ticks[6:])

    def test_estimates_must_reconcile(self):
        bars = [{"day": "2026-12-15 "+t[:2]+":"+t[2:]+":00", "open":1, "high":1,
                 "low":1, "close":1, "volume":1000} for t in pulse.SLOTS]
        r = pulse.estimated(bars,48500)
        self.assertEqual(sum(r["a"]),48500)
        self.assertFalse(r["actual"])
        with self.assertRaises(ValueError):
            pulse.estimated(bars[:-1],48500)
        with self.assertRaises(ValueError):
            pulse.estimated(bars,70000)

    def test_no_lookahead(self):
        rows = [{"a":[100+i*10 for i in range(48)]} for _ in range(61)]
        rows[-1]["a"] = [100000000]*48
        pulse.score(rows)
        self.assertNotIn("limits",rows[-2])
        self.assertEqual(rows[-1]["limits"],[1,1,1])

    def test_archive_increment(self):
        data = archive(daily.PULSE)
        subset = dict(data,days=data["days"][:-1],
                      series={c:r[:-1] for c,r in data["series"].items()})
        def ticks(symbol):
            row = data["series"][symbol[2:]][-1]
            values = [f"0930 {row['p'][0]/1000} 0 0"]
            cumulative = 0
            for t,p,a in zip(pulse.SLOTS,row["p"][1:],row["a"]):
                cumulative += a
                values.append(f"{t} {p/1000} 1 {cumulative}")
            return {data["days"][-1]:values}
        official = {"config":{"codes":list(data["series"])}, "series":{
            c:[{"date":d, "close":r["p"][-1]/1000} for d,r in zip(data["days"],rows)]
            for c,rows in data["series"].items()}}
        official["series"]["TOTAL"] = [{"date":d} for d in data["days"]]
        quotes = Mock()
        quotes.recent.side_effect = ticks
        with patch.object(pulse.time,"sleep"):
            got = pulse.collect(official,subset,quotes)
        quotes.older.assert_not_called()
        self.assertEqual(got["series"],data["series"])


class PublicationTest(unittest.TestCase):
    def test_holiday_and_stale(self):
        for name in daily.EXTRA:
            data = archive(name)
            target = datetime.fromisoformat("2099-01-05T20:00:00+08:00")
            self.assertFalse(daily.fresh("etf",{name:data},target))
            data["config"]["checkedFor"]="2099-01-05"
            self.assertTrue(daily.fresh("etf",{name:data},target))
            self.assertFalse(daily.belongs(name,"cnn"))
            self.assertFalse(daily.belongs(name,"semis"))

    def test_initial_publication_can_seed_but_verification_cannot(self):
        home = Path("web/index.html").read_bytes()
        with patch.dict(daily.os.environ, GITHUB_RUN_ID="test"), \
                patch.object(daily.subprocess,"check_output",return_value=home), \
                patch.object(daily,"FILES",{n:daily.FILES[n] for n in daily.EXTRA}), \
                patch.object(daily,"save"), patch.object(daily.time,"sleep"):
            self.assertEqual(set(daily.restore("site",True)),set(daily.EXTRA))
            with self.assertRaises(ValueError):
                daily.restore("etf")
            with self.assertRaises(RuntimeError):
                daily.verify()


if __name__ == "__main__":
    unittest.main()
