"""Offline checks for cash flow conventions and incremental updates."""
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import collect_buybacks as b
import collect_semis as semis


class BuybacksTest(unittest.TestCase):
    def test_micron_authorization_not_cash(self):
        text = """December 17, 2026 authorized a $36.00 billion increase in the amount
            authorized under its stock repurchase program.
            STATEMENTS OF CASH FLOWS (In millions) Three months ended December 3, 2026
            Cash flows from operating activities
            Repurchases of common stock - withholdings on employee equity awards (1,403 ) (367 )
            Repurchases of common stock - repurchase program — (300 )"""
        row = b.parse_release("MU", "2027Q1", "url", text)
        self.assertEqual((row["buy"], row["increase"], row["tax"]), (0, 36000, 1403))
        with self.assertRaises(ValueError):
            b.parse_release("MU", "2027Q2", "url", text)
        with self.assertRaises(ValueError):
            b.parse_release("MU", "2027Q1", "url", text.split("awards")[0])

    def test_discrete_columns(self):
        text = """November 17, 2026 third quarter ended October 25, 2026
            approved an increase of $150 billion to the company’s share repurchase authorization
            $227.3 billion remaining under its share repurchase authorization.
            STATEMENTS OF CASH FLOWS (In millions) Three Months Ended Nine Months Ended
            Cash flows from operating activities
            Payments related to repurchases of common stock (22,122 ) (12,456 ) (61,166 )
            Payments related to employee stock plan taxes (1,707 ) (2,429 )"""
        row = b.parse_release("NVDA", "2027Q3", "url", text)
        self.assertEqual((row["increase"], row["balance"]), (150000, 227300))
        self.assertEqual((row["buy"], row["tax"]), (22122, 1707))
        dated = text.replace("$227.3", "As of November 17, 2026, $227.3")
        self.assertNotIn("balance", b.parse_release("NVDA", "2027Q3", "url", dated))
        closing = dated.replace("As of November 17", "As of October 25")
        self.assertEqual(b.parse_release("NVDA", "2027Q3", "url", closing)["balance"], 227300)

    def test_ytd_gaps_and_rollover(self):
        raw = {"2025Q4":dict(buy=900,tax=None), "2026Q1":dict(buy=300,tax=367),
               "2026Q2":dict(buy=650,tax=545), "2026Q3":dict(buy=650,tax=762)}
        rows = b.quarters("MU", raw)
        self.assertEqual([v["buy"] for v in rows.values()], [None, 300, 350, 0])
        self.assertEqual(rows["2026Q2"]["tax"], 178)
        self.assertEqual(b.quarters("AMD", raw)["2026Q3"]["buy"], 650)
        raw["2026Q3"]["buy"] = 600
        with self.assertRaises(ValueError):
            b.quarters("QCOM", raw)

    def test_qualcomm_filing(self):
        page = """CASH FLOWS - USD ($) $ in Millions 12 Months Ended Sep. 27, 2026 Sep. 28, 2025
            Repurchases and retirements of common stock (7,817) (8,791)
            Payments of tax withholdings related to vesting of share-based awards (1,134) (1,115)
            At September 27, 2026, $19.6 billion remained authorized for repurchase under our stock repurchase program"""
        rows = b.qualcomm("2026Q4", "url", page)
        self.assertEqual(rows["2026Q4"]["balance"], 19600)
        self.assertNotIn("balance", rows["2025Q4"])
        self.assertEqual(rows["2025Q4"]["buy"], 8791)
        rows["2026Q3"] = dict(buy=6806, tax=888)
        self.assertEqual(b.quarters("QCOM", rows)["2026Q4"]["buy"], 1011)
        q1 = page.replace("12 Months", "3 Months").replace(
            "Sep. 27, 2026 Sep. 28, 2025", "January 3, 2027 Dec. 28, 2025")
        self.assertEqual(b.qualcomm("2027Q1", "url", q1)["2027Q1"]["end"], "2027-01-03")
        with self.assertRaisesRegex(ValueError, "quarter mismatch"):
            b.qualcomm("2026Q3", "url", page.replace("12 Months", "9 Months"))

    def test_balance_uses_matching_date_and_never_adds_new_authority(self):
        text = """As of September 26, 2026, $9.2 billion remained available for future stock repurchases.
            Today we authorized a $36 billion increase in the stock repurchase program.
            As of December 17, 2026, we had approximately $52,000 million in remaining share repurchase authorization."""
        self.assertEqual(b.dated_balance(text,"2026-09-26"),9200)
        self.assertEqual(b.dated_balance(text,"2026-12-17"),52000)
        self.assertIsNone(b.dated_balance(text,"2026-12-03"))
        self.assertEqual(b.dated_balance(text.replace("9.2","0"),"2026-09-26"),0)
        with self.assertRaises(ValueError):
            b.dated_balance(text+text.replace("9.2","10"),"2026-09-26")

    def test_amd_late_filing_and_reuse(self):
        url = b.IR["AMD"] + "/financial-information/sec-filings/content/0000002488-26-000191/amd-20260926.htm"
        page = f'<a href="{url}">10-Q</a>'
        row = dict(end="2026-09-26",url="earnings",buy=0)
        b.amd_balance("",row,self.fail)
        self.assertNotIn("balance",row)
        with self.assertRaises(ValueError):
            b.amd_balance(page,row,lambda u: "The approved limit is $14 billion.")
        with self.assertRaises(ValueError):
            b.amd_balance(page.replace(b.IR["AMD"],"https://example.com"),row,self.fail)
        b.amd_balance(page,row,lambda u: "As of September 26, 2026, $ <span>9.2</span> billion remained available for future stock repurchases.")
        self.assertEqual((row["url"],row["balanceUrl"],row["balance"]),("earnings",url,9200))
        b.amd_balance(page,row,self.fail)

    def test_missing_korean_cash_not_zero(self):
        text = ("millions KRW Fiscal Quarter Q3 2026 Q2 2026 Q1 2026 Period Ending "
                "Sep 30, 2026 Jun 30, 2026 Mar 31, 2026 Operating Cash Flow "
                "Repurchase of Common Stock -28,841,739 - 0 ")
        rows = b.korean_cash(text)
        self.assertEqual([r["buy"] for r in rows.values()], [28841739,None,0])
        for invalid in [text.replace("KRW","USD"), text.replace("Q3","Q2"), text.replace("-28","28")]:
            with self.assertRaises(ValueError):
                b.korean_cash(invalid)

    def test_incremental_cash(self):
        url = b.IR["MU"] + "/release"
        index = json.dumps({"GetFinancialReportListResult": [
            dict(ReportYear=2026,ReportSubType="Second Quarter",
                 Documents=[dict(DocumentCategory="news",DocumentPath=url)])]})
        old = {"2026Q1":dict(buy=300,tax=367), "2026Q2":dict(buy=650,tax=545,url=url)}
        rows = b.quarters("MU", old)
        def get(address):
            self.assertEqual(address, b.IR["MU"] + b.REPORTS)
            return index
        new = b.refresh_cash("MU", rows, get)
        self.assertEqual(new, old)
        self.assertEqual(b.quarters("MU", new), rows)

    def test_untrusted_urls_and_feed_deduplication(self):
        for url in ("https://other.example/","javascript:bad","//ir.amd.com@other.example/"):
            with self.assertRaises(ValueError):
                b.link("AMD", url)
        feed = """<rss><channel><item><title>Announces New $6 Billion Share Repurchase Authorization</title>
           <pubDate>Thu, 17 Dec 2026 16:01:00 -0500</pubDate>
           <link>http://ir.amd.com/new</link></item></channel></rss>"""
        first = b.announcements("AMD",feed,[])
        self.assertEqual(first[0]["increase"],6000)
        self.assertEqual(first[0]["url"],"https://ir.amd.com/new")
        self.assertEqual(b.announcements("AMD",feed,first), first)

    cap_page = """quote:{td:"2026-12-18",ts:1797607200973.4436,uid:"MU"},
        curr:{main:"USD",price:"USD",dividend:"USD",financial:"USD"},marketCap:872367259687,uid:"MU",
        statement:"ratios",period:"quarterly",
        financialData:{datekey:["TTM","2026-12-03","2026-09-03","2026-05-28"],
        marketcap:[872367259687,863798505624,1082139341562.0001,null]}"""
    cap_now = datetime(2026,12,18,15,30,tzinfo=timezone.utc)

    def test_current_cap_is_separate_from_quarter_end(self):
        result = b.capitalization("MU",self.cap_page,self.cap_now)
        self.assertEqual(result["asOf"],"2026-12-18T15:20:00+00:00")
        self.assertEqual(result["value"],872367.259687)
        self.assertEqual(result["quarters"],{"2026-12-03":863798.505624,"2026-09-03":1082139.341562})
        result["quarters"]["2024-01-01"] = 150000
        self.assertEqual(b.capitalization("MU",self.cap_page,self.cap_now,result),result)
        kr = self.cap_page.replace("MU","KRX-000660").replace("USD","KRW").replace(
            "1797607200973.4436","1797575429000").replace("872367259687","871117830100000")
        cap = b.capitalization("SK",kr,self.cap_now)
        self.assertEqual((cap["currency"],cap["value"]),("KRW",871117830.1))

    def test_market_cap_guards(self):
        for before,after in (("USD","KRW"),("MU","AMD"),("TTM","2026-12-17"),
                             ("2026-12-18","2026-12-17"),("2026-12-03","2027-12-03"),
                             ("872367259687","0"),("863798505624,",""),("quarterly","annual"),
                             ("[872367259687","[872367259"),("863798505624","-25")):
            with self.subTest(change=(before,after)), self.assertRaises(ValueError):
                b.capitalization("MU",self.cap_page.replace(before,after),self.cap_now)
        for days in (-1,11):
            with self.assertRaises(ValueError):
                b.capitalization("MU",self.cap_page,self.cap_now+timedelta(days=days))
        with self.assertRaises(ValueError):
            b.capitalization("MU",self.cap_page,self.cap_now,{"asOf":self.cap_now.isoformat()})

    def test_failure_isolation(self):
        old = semis.load(semis.PUBLIC)["buybacks"]
        feed = "<rss><channel><item><title>Other news</title></item></channel></rss>"
        def get(url):
            if url in b.FEEDS.values():
                return feed
            if url == b.SK_CASH:
                return ("millions KRW Fiscal Quarter Q4 2026 Period Ending Dec 31, 2026 "
                        "Operating Cash Flow Repurchase of Common Stock -1,234 ")
            raise TimeoutError()
        with patch("builtins.print"):
            data = b.refresh(old, datetime(2027, 3, 1, tzinfo=timezone.utc), get)
        self.assertEqual(data["MU"]["rows"],old["MU"]["rows"])
        self.assertEqual(data["MU"]["checked"],old["MU"]["checked"])
        self.assertEqual(data["MU"]["failed"],["财报","市值"])
        self.assertEqual(data["SK"]["failed"],["市值"])
        self.assertEqual(data["SK"]["cap"],old["SK"]["cap"])
        self.assertEqual(data["SK"]["rows"]["2026Q4"]["buy"],1234)
        self.assertEqual(data["SK"]["rows"]["2026Q3"],old["SK"]["rows"]["2026Q3"])


if __name__ == "__main__":
    unittest.main()
