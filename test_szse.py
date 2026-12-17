"""离线运行 python -m unittest test_szse"""
import unittest
from unittest.mock import call, patch

import pandas as pd
import requests

import _quick_build as build


DAYS = ["2026-12-16", "2026-12-17"]
CODE = "159919"


def frame(day, value=100000000):
    return pd.DataFrame([{"日期": day, "基金代码": CODE, "基金份额": value}])


class ShareTest(unittest.TestCase):
    def setUp(self):
        self.sleep = self.enterContext(patch.object(build.time, "sleep"))
        self.fetch = self.enterContext(patch.object(build.ak, "fund_scale_daily_szse"))
        self.timeout = build.ak.get_timeout()

    def tearDown(self):
        self.assertEqual(build.ak.get_timeout(), self.timeout)

    def test_reset_timeout_then_success(self):
        def reply(**kwargs):
            self.assertEqual(build.ak.get_timeout(), (10, 30))
            return frame(DAYS[1])
        self.fetch.side_effect = [requests.ConnectionError("reset"), requests.Timeout(), frame(DAYS[1])]
        shares = {DAYS[0]: {CODE: 2}}
        build.fill_szse(DAYS, [CODE], shares, {})
        self.assertEqual(self.sleep.call_args_list, [call(30), call(60)])
        self.assertEqual(shares, {DAYS[0]: {CODE: 2}, DAYS[1]: {CODE: 1}})
        self.assertEqual(self.fetch.call_count, 3)
        self.fetch.side_effect = reply
        build.fill_szse(DAYS[1:], [CODE], {}, {})

    def test_partial_response(self):
        self.fetch.side_effect = [frame(DAYS[0]), frame(DAYS[1])]
        build.fill_szse(DAYS, [CODE], {}, {})
        self.assertEqual(self.fetch.call_args_list, [
            call(start_date="20261216", end_date="20261217", symbol="ETF"),
            call(start_date="20261217", end_date="20261217", symbol="ETF")])
        self.sleep.assert_called_once_with(30)

    def test_incomplete_stops(self):
        self.fetch.side_effect = [pd.DataFrame(), frame(DAYS[1], float("nan")), ConnectionResetError()]
        with self.assertRaises(RuntimeError):
            build.fill_szse(DAYS[1:], [CODE], {}, {})
        self.assertEqual(self.sleep.call_args_list, [call(30), call(60)])
        self.assertEqual(self.fetch.call_count, 3)

    def test_permanent_error(self):
        response = requests.Response()
        response.status_code = 403
        self.fetch.side_effect = requests.HTTPError(response=response)
        with self.assertRaises(requests.HTTPError):
            build.fill_szse(DAYS, [CODE], {}, {})
        self.sleep.assert_not_called()

    def test_no_gap_after_listing(self):
        build.fill_szse(DAYS, [CODE], {DAYS[1]: {CODE: 1}},
                        {CODE: [{"date": DAYS[1], "share": 1}]})
        self.fetch.assert_not_called()

    def test_old_gap_does_not_block_new_day(self):
        self.fetch.return_value = frame(DAYS[1])
        shares = {}
        build.fill_szse(DAYS, [CODE], shares, {}, base=DAYS[0])
        self.assertEqual(shares, {DAYS[1]: {CODE: 1}})
        self.sleep.assert_not_called()

    def test_new_gap_blocks_even_when_latest_present(self):
        self.fetch.return_value = frame(DAYS[1])
        with self.assertRaises(RuntimeError):
            build.fill_szse(DAYS, [CODE], {}, {}, base="2026-12-15")

    def test_batches(self):
        days = pd.date_range("2025-01-01", periods=320).strftime("%Y-%m-%d").tolist()
        batches = list(build.szse_batches(days, [CODE], {days[290]: {CODE: 2}}, {}))
        self.assertEqual([len(b) for b in batches], [29, 150, 140])
        self.assertEqual(max(batches[0]), days[-1])
