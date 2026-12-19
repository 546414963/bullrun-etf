"""无需网络或行情依赖，使用库内历史快照回归核验合并日处理。"""
import json
import unittest
from copy import deepcopy
from pathlib import Path

from etf_official import MERGER_DAY, SEG_THRS, prepare_official


class MergerTest(unittest.TestCase):
    def setUp(self):
        text = Path("web/data_etf_official.js").read_text(encoding="utf-8")
        self.data = json.loads(text.split("=", 1)[1].strip().rstrip(";"))
        self.series = self.data["series"]
        self.day = {code: next(row for row in rows if row["date"] == MERGER_DAY)
                    for code, rows in self.series.items()}
        # 模拟发布时还原的旧云端数据。避免已修复的本地快照让迁移测试失效。
        self.day["510310"].pop("scaleShare", None)
        self.day["510310"].update(chg=-595.1707, flow=-951.6779)
        self.day["TOTAL"]["flow"] = -857.9481
        self.data["segments"] = {}
        self.data["monthlyTable"] = []

    def test_day_month_and_thresholds(self):
        prepare_official(self.data)
        row = self.day["510310"]
        self.assertEqual((row["chg"], row["flow"], row["share"]), (28.86, 46.1471, 623.4724))
        self.assertEqual(round(row["scaleShare"] * row["close"], 2), 1994.76)
        self.assertEqual(self.day["TOTAL"]["flow"], 139.8769)
        following = next(r for r in self.series["510310"] if r["date"] == "2024-09-23")
        self.assertEqual(following["flow"], 1.8218)
        year = next(r for r in self.data["monthlyTable"] if r["period"] == "▸2024 年")
        self.assertEqual(year["flow"], 6972.34)
        self.assertEqual(set(self.data["segments"]), {str(n) for n in SEG_THRS})
        segment = next(s for s in self.data["segments"]["80"] if s["startDate"] == "2024-09-30")
        self.assertEqual((segment["days"], segment["net"]), (3, 1234.95))
        copy = deepcopy(self.data)
        prepare_official(self.data)
        self.assertEqual(self.data, copy)

    def test_missing_previous_share_keeps_flow_unknown(self):
        next(r for r in self.series["510310"] if r["date"] == "2024-09-19")["share"] = None
        prepare_official(self.data)
        self.assertIsNone(self.day["510310"]["flow"])
        self.assertIsNone(self.day["TOTAL"]["flow"])

    def test_missing_peer_is_not_zero(self):
        self.day["510300"]["flow"] = None
        prepare_official(self.data)
        self.assertIsNone(self.day["TOTAL"]["flow"])

    def test_source_mismatch_fails_closed(self):
        self.day["510310"]["share"] = 624
        with self.assertRaises(ValueError):
            prepare_official(self.data)
