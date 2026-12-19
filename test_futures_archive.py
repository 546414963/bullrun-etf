"""期指归档离线回归。报价接口、日期及缺口均由测试注入。"""
import unittest
from unittest.mock import Mock, patch

import futures_archive as f


class Quotes:
    def __init__(self, days):
        self.days = days
        self.daily_requests = set()

    def get(self, symbol, minute=False):
        if minute:
            # 刻意让分钟末点与日线收盘矛盾，且部分合约不返回末点。
            return {f"{d} {t}": 3000 + i for d in self.days for i, t in enumerate(f.TIMES)
                    if not (t == "15:00" and symbol.startswith("IC"))}
        self.daily_requests.add(symbol)
        return {d: 4100 + i for i, d in enumerate(self.days)}

    def supplement(self, symbol):
        return {}


class FuturesArchiveTest(unittest.TestCase):
    def test_regular_delivery_and_incremental_closes(self):
        days = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"]
        old = f.build(days[:1], {}, Quotes(days))
        for limit in range(2, len(days) + 1):
            quotes = Quotes(days)
            day = days[limit-1]
            old = f.build(days[:limit], old, quotes)
            for code, spot in f.INDEX.items():
                self.assertTrue({spot, *(code + m for m in old["contracts"][day])}
                                <= quotes.daily_requests)
                self.assertEqual(old["daily"][day][code], [4100 + limit-1] * 5)
                rows = old["minutes"][day][code]
                self.assertEqual(rows[-1], ["15:00", *old["daily"][day][code]])
                self.assertEqual(rows[-2], ["14:59", *([3238] * 5)])
        self.assertEqual(old["contracts"][day], ["2701", "2702", "2703", "2706"])

    def test_existing_archive_repaired_without_mutating_input(self):
        days = ["2026-12-16", "2026-12-17"]
        old = f.build(days, {}, Quotes(days))
        old["minutes"][days[0]]["IC"][-1][1] = 3001
        old["daily"][days[1]]["IF"][2] = 4242
        with self.assertRaisesRegex(ValueError, "15:00"):
            f.validate(old)
        f.validate(old, check_closes=False)
        repaired = f.build(days, old, Quotes(days))
        self.assertEqual(repaired["minutes"][days[0]]["IC"][-1][1], 4100)
        self.assertEqual(repaired["daily"][days[1]]["IF"][2], 4101)
        self.assertEqual(old["minutes"][days[0]]["IC"][-1][1], 3001)

    def test_incomplete_daily_must_not_fall_back_to_minutes(self):
        day = "2026-12-17"
        quotes = Quotes([day])
        get = quotes.get
        quotes.get = lambda symbol, minute=False: (
            {} if not minute and symbol == "IC2703" else get(symbol, minute))
        with self.assertRaisesRegex(ValueError, "缺少收盘价"):
            f.build([day], {}, quotes)

    def test_tencent_spot_uses_only_explicit_exact_timestamp(self):
        group = {"date": "20261215", "data": ["0930 3985.4 123", "1458 3992.62 123",
                                               "1459 3992.61 123", "1500 3991.33 123"]}
        values = f.parse_supplement("sh000300", {"data": {"sh000300": {"data": [group]}}})
        self.assertEqual(values["2026-12-15 14:59"], 3992.61)
        self.assertNotIn("2026-12-15 09:30", values)
        self.assertNotIn("2026-12-15 14:57", values)

    def test_sina_minute_start_to_end_excludes_break_and_close_prints(self):
        values = f.parse_supplement("IC2703", [[
            ["09:30", "6355.000", "", "", "", "", "2026-12-16"],
            ["11:29", "6449.800"], ["11:30", "6450.000"], ["13:00", "6447.000"],
            ["14:38", "6407.000"], ["14:39", "6407.800"], ["14:40", "6409.400"],
            ["14:59", "6409.800"], ["15:00", "6409.600"],
        ]])
        self.assertEqual(values, {"2026-12-16 " + t: p for t, p in [
            ("09:31", 6355), ("11:30", 6449.8), ("13:01", 6447),
            ("14:39", 6407), ("14:40", 6407.8), ("14:41", 6409.4), ("15:00", 6409.8),
        ]})

    def test_only_repair_gaps_on_aligned_frames(self):
        day = "2026-12-16"
        rows = [[t, 3000 + i] for i, t in enumerate(f.TIMES)]
        for i in (0, 1, -1):
            rows[i][1] = None
        wrong = {f"{day} {t}": 3001+i for i, t in enumerate(f.TIMES)}
        f.fill_gaps(day, rows, 1, wrong)
        self.assertIsNone(rows[0][1])
        valid = {f"{day} {t}": 3000+i for i, t in enumerate(f.TIMES) if i != 1}
        valid["2026-12-17 09:32"] = 4001
        valid["2026-12-16 10:00"] = 9999
        f.fill_gaps(day, rows, 1, valid)
        self.assertEqual(rows[0], ["09:31", 3000])
        self.assertIsNone(rows[1][1])
        self.assertEqual(rows[29], ["10:00", 3029])
        self.assertIsNone(rows[-1][1])

    def test_supplement_failure_isolated_and_cached(self):
        quotes = f.Quotes()
        quotes.http = Mock()
        quotes.http.get.side_effect = TimeoutError
        with patch("time.sleep"), patch("builtins.print"):
            self.assertEqual(quotes.supplement("IC2703"), {})
            self.assertEqual(quotes.supplement("IC2703"), {})
        quotes.http.get.assert_called_once()

    @patch("time.sleep")
    def test_throttled_quotes_respect_retry_after_and_preserve_archive_budget(self, sleep):
        quotes = f.Quotes()
        quotes.http = Mock()
        throttled = Mock(status_code=429, headers={"Retry-After": "15"})
        success = Mock(status_code=200)
        success.json.return_value = [{"d": "2026-12-17", "c": 4100}]
        quotes.http.get.side_effect = [throttled, success, Mock(status_code=429, headers={})]
        self.assertEqual(quotes.get("IC2703"), {"2026-12-17": 4100})
        sleep.assert_any_call(15)
        self.assertEqual(quotes.wait_budget, 45)
        with self.assertRaisesRegex(f.QuotePaused, "429"):
            quotes.get("IC2706")
        with self.assertRaises(f.QuotePaused):
            quotes.get("sh000905")
        self.assertEqual(quotes.http.get.call_count, 3)
        self.assertEqual(f.retry_seconds(None), 60)
        with patch("time.time", return_value=1000):
            self.assertEqual(f.retry_seconds("Thu, 01 Jan 1970 00:18:00 GMT"), 80)

    @patch("time.sleep")
    def test_denied_source_skips_retries_and_same_provider_backup(self, _sleep):
        quotes = f.Quotes()
        quotes.http = Mock()
        quotes.http.get.return_value = Mock(status_code=403)
        with self.assertRaisesRegex(f.QuotePaused, "403"):
            quotes.get("IC2701")
        with patch("builtins.print"):
            self.assertEqual(quotes.supplement("IC2701"), {})
            quotes.http.get.assert_called_once()
            self.assertEqual(quotes.supplement("sh000300"), {})
            self.assertEqual(quotes.supplement("sh000905"), {})
        self.assertEqual(quotes.http.get.call_count, 2)

    def test_published_data_matches_daily(self):
        data = f.read_js(f.TARGET)
        f.validate(data)
        for day, frame in data["minutes"].items():
            for code, rows in frame.items():
                self.assertEqual(rows[-1], ["15:00", *data["daily"][day][code]])


if __name__ == "__main__":
    unittest.main()
