import os
import tempfile
import unittest
from itertools import permutations
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import daily
import json
from cnn_history import prepare_history
from trading_calendar import china_sessions, refresh_nyse, us_sessions


class CalendarTest(unittest.TestCase):
    def test_us_holidays(self):
        # 感恩节次日为提前收市，仍应出现在时间轴上。
        self.assertEqual(us_sessions("2026-11-25", "2026-11-29"), ["2026-11-25", "2026-11-27"])
        self.assertEqual(us_sessions("2026-04-02", "2026-04-06"), ["2026-04-02", "2026-04-06"])
        self.assertEqual(us_sessions("2021-12-31", "2022-01-03"), ["2021-12-31", "2022-01-03"])
        for day in ("2018-12-05", "2022-06-20", "2025-01-09", "2026-07-03"):
            self.assertEqual(us_sessions(day, day), [])
        self.assertIn("2026-02-17", us_sessions("2026-02-16", "2026-02-18"))

    def test_nyse_cache_and_fallback(self):
        days = ["January 1", "January 19", "February 16", "April 3", "May 25",
                "June 19", "July 3", "September 7", "November 26", "December 25"]
        page = "<table><tr><th>Holiday</th><th>2026</th></tr>" + "".join(
            f"<tr><th>{name}</th><td><span>{day}</span><sup>6</sup></td></tr>"
            for name, day in zip(["Thanksgiving", "Good Friday"] + ["holiday"]*8, days)
        ) + "</table>"
        cache = refresh_nyse({}, "2026-11-25", lambda url: page)
        self.assertEqual(cache["years"]["2026"][-2], "2026-11-26")
        self.assertIs(refresh_nyse(cache, "2026-11-25", self.fail), cache)
        self.assertIs(refresh_nyse(cache, "2026-11-26", lambda url: "unavailable"), cache)

    def test_mainland_holidays_and_weekend_makeup_days(self):
        dates = [f"2026-02-{i:02d}" for i in range(1, 29)]
        flags = [{"jyrq": d, "jybz": int(not 16 <= int(d[-2:]) <= 23)} for d in dates]
        got = china_sessions(dates[0], dates[-1], dates, lambda url: json.dumps({"data": flags}))
        self.assertEqual(got[9:11], ["2026-02-13", "2026-02-24"])
        self.assertNotIn("2026-02-28", got)
        self.assertEqual(china_sessions(dates[0], dates[-1], got, lambda url: "{}"), got)
        with self.assertRaises(ValueError):
            china_sessions(dates[0], dates[-1], [], lambda url: "{}")

    def test_gaps_are_not_holidays(self):
        rows = [{"date": d, "value": 10} for d in us_sessions("2026-05-01", "2026-11-27")
                if d != "2026-11-24"]
        snapshot = {"history": [{"date": "2026-11-26", "value": 21}], "indicators": {
            "market_momentum_sp500": {"series": rows},
            "market_momentum_sp125": {"series": [{"date": "2026-11-25", "value": 99}]}}}
        prepare_history(snapshot, get=lambda url: "observation_date,SP500\n2026-11-24,135\n2026-11-26,88")
        self.assertNotIn("2026-11-26", snapshot["tradingDays"])
        self.assertIn("2026-11-24", snapshot["tradingDays"])
        self.assertEqual(snapshot["history"][0]["date"], "2026-11-26")
        av = {r["date"]: r["value"] for r in snapshot["indicators"]["market_momentum_sp125"]["series"]}
        self.assertEqual(av["2026-11-24"], 11)
        self.assertEqual(av["2026-11-25"], 99)
        self.assertNotIn("2026-11-26", av)
        prepare_history(snapshot, get=self.fail)

    def test_publish_preserves_newest_snapshot_and_verified_repair(self):
        live = daily.parse(daily.CNN, Path("web/data_fear_greed.js").read_text(encoding="utf-8"))
        live["updated"] = "2099-01-01T00:00:00+00:00"
        prices = live["indicators"]["market_momentum_sp500"]
        prices["series"] = [r for r in prices["series"] if r["date"] != "2026-03-12"]
        with patch.object(daily, "FILES", {daily.CNN: "CNN_FNG_DATA"}), \
             patch.object(daily, "published", return_value=live), patch.object(daily, "save"):
            merged = daily.restore("site", publishing=True)[daily.CNN]
        self.assertEqual(merged["updated"], "2099-01-01T00:00:00+00:00")
        self.assertEqual([r["value"] for r in prices["series"] if r["date"] == "2026-03-12"], [6672.62])


class DailyTest(unittest.TestCase):
    def test_before_open_across_dst(self):
        for day, hour in [("03-06",19), ("03-09",18), ("10-30",18), ("11-02",19)]:
            now = datetime.fromisoformat(f"2026-{day}T22:10:00+08:00")
            target = daily.due(now, "cnn")
            self.assertEqual(target, now.replace(hour=hour, minute=55))
            self.assertEqual(target.astimezone(daily.ZoneInfo("America/New_York")).strftime("%H:%M"), "06:55")

    def test_cnn_each_window_has_its_own_freshness_cutoff(self):
        slots = daily.plan(active="winter")[0]["cnn"]
        self.assertEqual(len(slots), 4)
        for hour, minute, days in slots:
            for day in days:
                start = datetime(2026, 12, 14 + day - 1, hour, minute, tzinfo=daily.BJT)
                self.assertEqual(daily.due(start, "cnn"), start)
                before = start - daily.timedelta(seconds=1)
                self.assertLess(daily.due(before, "cnn"), start)
                archive = {daily.CNN: {"updated": before.isoformat()}}
                self.assertFalse(daily.fresh("cnn", archive, start))
                archive[daily.CNN]["updated"] = (start + daily.timedelta(minutes=10)).isoformat()
                self.assertTrue(daily.fresh("cnn", archive, start))

    def test_new_gap_blocks_publish(self):
        name = "data_etf_official"
        rows = [{"date": day, "share": 1, "close": 2} for day in
                ("2026-12-15", "2026-12-16", "2026-12-17")]
        data = {"config": {"codes": ["159919"], "latest": rows[-1]["date"]},
                "series": {"159919": rows, "TOTAL": [rows[-1]]},
                "totalFund": {"latestDate": rows[-1]["date"]}}
        with patch.dict(os.environ, DAILY_TARGET="2026-12-17", BASE_data_etf_official="2026-12-15"), \
             patch.object(daily, "FILES", [name]), patch.object(Path, "read_text", return_value=""), \
             patch.object(daily, "parse", return_value=data), patch.object(daily, "save") as save:
            for field in ("share", "close"):
                with patch.dict(rows[1], {field: None}), self.assertRaisesRegex(ValueError, "2026-12-16 159919"):
                    daily.validate("etf")
            save.assert_not_called()
            rows[0]["share"] = None
            daily.validate("etf")
            save.assert_called_once()

    def test_schedule(self):
        primary, entries = daily.plan(active=daily.season(datetime.now(daily.BJT)))
        for cron, sources in entries.items():
            with tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp) / "out"
                with patch.dict(os.environ, TRIGGER=cron, GITHUB_OUTPUT=str(output),
                                CNN_WINDOW_MINUTES="10"):
                    daily.route()
                for source in primary:
                    self.assertIn(f"{source}={str(source in sources).lower()}", output.read_text())

    def test_change_and_weekend(self):
        import re
        text = daily.SCHEDULE.read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / "schedule.yml"
            config.write_text(re.sub(r'cron: .*? # etf-main', 'cron: "30 21 * * 1-5" # etf-main',
                                     text), encoding="utf-8")
            for now, day in [("2026-12-18T21:29", 17), ("2026-12-18T21:30", 18),
                             ("2026-12-19T06:00", 18), ("2026-12-21T08:00", 18)]:
                target = daily.due(datetime.fromisoformat(now+"+08:00"), "etf", config)
                self.assertEqual((target.day, target.hour, target.minute), (day, 21, 30))

    def test_parallel_results(self):
        for order in permutations(("etf", "cnn", "semis")):
            live = {name: 1 for name in daily.FILES}
            def read(path, **kwargs):
                return 2 if path.parent.name == "incoming" else 0
            with patch.object(daily, "published", side_effect=live.__getitem__), \
                 patch.object(Path, "read_text", read), \
                 patch.object(daily, "parse", side_effect=lambda name, value: value), \
                 patch.object(daily, "stamp", side_effect=lambda name, value: value), \
                 patch.object(daily, "save"):
                for source in order:
                    live.update(daily.restore(source, publishing=True))
                self.assertEqual(set(live.values()), {2})
                self.assertEqual(daily.restore("site", publishing=True), live)
                live[daily.CNN] = 3
                with self.assertRaises(ValueError):
                    daily.restore("cnn", publishing=True)

    def test_semis_due_and_retry(self):
        now = datetime.fromisoformat("2026-12-21T09:15+08:00")
        target = daily.due(now, "semis")
        hour, minute, days = daily.plan()[0]["semis"][0]
        self.assertEqual((target.hour, target.minute), (hour, minute))
        self.assertIn(target.isoweekday(), days)
        self.assertLessEqual(target, now)
        current = {"checked": now.isoformat(), "failed": []}
        self.assertTrue(daily.fresh("semis", {daily.SEMIS: current}, target))
        current["failed"].append("gpu")
        self.assertFalse(daily.fresh("semis", {daily.SEMIS: current}, target))

    def test_semis_archive(self):
        path = Path(__file__).resolve().parents[1] / "web/data_semis.js"
        data = daily.parse(daily.SEMIS, path.read_text(encoding="utf-8"))
        self.assertEqual(data["market"]["date"], data["market"]["days"][-1])
        self.assertFalse(daily.belongs(daily.SEMIS, "etf"))
        self.assertFalse(daily.belongs(daily.SEMIS, "cnn"))

    def test_section_bootstrap_preserves_newer_published_market(self):
        local = daily.parse(daily.SEMIS, Path("web/data_semis.js").read_text(encoding="utf-8"))
        live = dict(local, checked="2099-01-01T00:00:00+00:00")
        expected = live.pop("buybacks")
        initial_cta = live.pop("cta")
        with patch.object(daily, "FILES", {daily.SEMIS: "SEMIS"}), \
             patch.object(daily, "published", return_value=live), patch.object(daily, "save"):
            merged = daily.restore("site", publishing=True)[daily.SEMIS]
            self.assertEqual(merged["checked"], live["checked"])
            self.assertEqual(merged["buybacks"], expected)
            self.assertEqual(merged["cta"], initial_cta)
            live["buybacks"] = {"MU": {"checked": live["checked"]}}
            live["cta"] = {"date": "2099-01-01"}
            upgraded = daily.restore("site", publishing=True)[daily.SEMIS]
            self.assertEqual(upgraded["cta"], initial_cta)
            self.assertEqual(upgraded["buybacks"], live["buybacks"])
            live["cta"] = dict(initial_cta, checked=live["checked"])
            self.assertEqual(daily.restore("site", publishing=True)[daily.SEMIS], live)

    def test_cta_publication_rejects_truncated_data(self):
        data = daily.parse(daily.SEMIS, Path("web/data_semis.js").read_text(encoding="utf-8"))
        model = data["cta"]
        daily.check_cta(model)
        row = model["tickers"]["NDX"]
        hits = row["trendSamples"]["21"]["short"]["hits"]
        hits["10"] += 1
        with self.assertRaisesRegex(ValueError,"risk"):
            daily.check_cta(model)
        hits["10"] -= 1
        last = row["trend"].pop()
        with self.assertRaisesRegex(ValueError,"series"):
            daily.check_cta(model)
        row["trend"].append(last)
        model["tickers"]["NDX"]["scenarios"]["5"]["custom"].pop()
        with self.assertRaisesRegex(ValueError,"scenario"):
            daily.check_cta(model)
        model["tickers"]["NDX"]["performance"].pop()
        with self.assertRaisesRegex(ValueError,"series"):
            daily.check_cta(model)

    def test_cap_seed_preserves_newer_filings_and_live_market_cap(self):
        local = daily.parse(daily.SEMIS, Path("web/data_semis.js").read_text(encoding="utf-8"))
        online = {"MU": {"rows": {"2098Q4": {"buy": 27}}},
                  "SK": {"rows": {"2098Q4": {"buy": 34}}, "cap": {"value": 8120000}}}
        live = dict(local, checked="2099-01-01T00:00:00+00:00", buybacks=online)
        with patch.object(daily, "FILES", {daily.SEMIS: "SEMIS"}), \
             patch.object(daily, "published", return_value=live), patch.object(daily, "save"):
            merged = daily.restore("site", publishing=True)[daily.SEMIS]["buybacks"]
            self.assertEqual(merged["MU"]["cap"], local["buybacks"]["MU"]["cap"])
            self.assertEqual(merged["MU"]["rows"]["2098Q4"]["buy"], 27)
            self.assertEqual(merged["SK"]["cap"]["value"], 8120000)

    def test_first_semis_publication_requires_real_archive_on_verify(self):
        homepage = "<!DOCTYPE html><title>市场周期监控-首页</title>".encode()
        with patch.dict(os.environ, GITHUB_RUN_ID="offline"), \
             patch.object(daily.subprocess, "check_output", return_value=homepage), \
             patch.object(daily, "FILES", {daily.SEMIS: "SEMIS"}), \
             patch.object(daily, "save"), patch.object(daily.time, "sleep"):
            self.assertIn(daily.SEMIS, daily.restore("site", publishing=True))
            with self.assertRaises(ValueError):
                daily.restore("semis")
            with self.assertRaises(RuntimeError):
                daily.verify()


if __name__ == "__main__":
    unittest.main()
