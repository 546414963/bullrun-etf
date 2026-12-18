"""No network or provider fixtures required."""
import json
import math
import statistics
import unittest
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

import cta_model as m
import cta_sources as sources


class CtaTests(unittest.TestCase):
    def test_ewma_uses_simple_returns(self):
        vols = m.volatility(m.changes([100., 110., 88.]))
        self.assertAlmostEqual(vols[1], math.sqrt(.06 * .1**2 * 252))
        self.assertAlmostEqual(vols[2], math.sqrt((.94 * .06 * .1**2 + .06 * .2**2) * 252))

    def test_flat_and_bounds(self):
        r = m.model([100.] * 600, 0)
        self.assertEqual((r["net"], r["rank"], r["regime"]), (0., 50., "flat"))
        self.assertIsNone(r["scale"])
        self.assertEqual(r["stops"], {"sell": [], "cover": []})
        for side in (-1,1):
            state,history,_ = m.simulate([100*math.exp(side*.003*i) for i in range(600)])
            self.assertTrue(all(0 < side*net <= 100 for net in history))
            self.assertEqual(state.scale,1)
            self.assertEqual(len(state.levels()["sell" if side==1 else "cover"]),9)
        for x in (float("nan"), 0., -1., float("inf")):
            with self.assertRaises(ValueError):
                m.model([100.] * 600 + [x], 0)

    def test_ema_spread_scaling_and_risk(self):
        prices = [90.]*550 + [110.]*49 + [92.]
        state,_,_ = m.simulate(prices)
        self.assertAlmostEqual(state.scale, .15/m.volatility(m.changes(prices))[-1])
        self.assertLess(prices[-1], state.ema[200])
        self.assertGreater(state.signals[-1],0)
        self.assertEqual(len(state.sleeves),12)
        self.assertAlmostEqual(state.net,sum(row["contribution"] for row in state.describe()),places=3)
        for fast,slow,width in m.SPECS:
            a,b = 1-2/(fast+1),1-2/(slow+1)
            self.assertAlmostEqual(width**2,sum((a**j-b**j)**2 for j in range(1,4000)))
            self.assertAlmostEqual(state.ema[fast], (90*a**49+110*(1-a**49))*a+92*(1-a))

    def test_trend_before_stops_and_sizing_and_simple_averages(self):
        prices = [100 + 10*math.sin(i/10) + .05*i for i in range(600)]
        model = m.model(prices, 0)
        self.assertEqual(len(model["trend"]), len(model["exposure"]))
        self.assertEqual(model["trend"][:-21],
                         [round(x,4) for x in m.simulate(prices[:-21])[2]])
        expected = statistics.mean(s["signal"] for s in model["signals"])
        self.assertAlmostEqual(model["trend"][-1], expected, places=3)
        self.assertEqual(model["direction"],m.regime(expected))
        self.assertNotEqual(model["trend"][-1], model["net"])
        for days,ma in zip((50,120,200),model["averages"],strict=True):
            average = sum(prices[-days:])/days
            self.assertEqual(ma["days"],days)
            self.assertEqual(ma["value"],round(average,2))
            self.assertEqual(ma["gap"],round(100*(prices[-1]/average-1),4))

    def test_stop_is_one_way_and_reentry_waits_for_breakout(self):
        for side in (1,-1):
            position = m.advance(0,None,side,100,.03,1,True)
            self.assertAlmostEqual(position[1],100*math.exp(-side*.03))
            self.assertEqual(m.advance(*position,side,100,.08,1,False),position)
            exit_state = m.advance(*position,side,position[1],.01,1,False)
            self.assertEqual(exit_state,(0,None))
            self.assertEqual(m.advance(*exit_state,side,100,.01,1,False),exit_state)
            self.assertEqual(m.advance(*exit_state,side,100,.03,1,True),position)
            self.assertEqual(m.advance(*position,-side,100,.01,1,False)[0],-side)
            self.assertEqual(m.advance(*position,0,100,.01,1,False),(0,None))
            self.assertEqual(m.advance(*exit_state,side,100,.01,None,False),(side,None))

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
            shapes = m.paths(prices,m.volatility(m.changes(prices)),h)
            self.assertEqual(path["n"],len(shapes))
            self.assertTrue(all(len(s)==h and s[-1]==1 for s in shapes))
            # Replaying the whole price history must match branching from the last state.
            ends = [m.simulate(prices+[prices[-1]*x for x in s])[0].net for s in shapes]
            self.assertEqual(flat["exposure"],round(statistics.median(ends),4))
            self.assertGreater(flat["high"],flat["low"])
            for i, v in enumerate(path["custom"]):
                self.assertEqual(v["move"], i-20)
                self.assertAlmostEqual(v["delta"], v["exposure"]-r["net"], places=3)
                self.assertLessEqual(abs(v["exposure"]), 100)
                self.assertLessEqual(v["low"],v["delta"])
                self.assertGreaterEqual(v["high"],v["delta"])

    def test_ranks_and_nonoverlapping_samples(self):
        self.assertEqual(m.percentile([1,2,3]), 100)
        self.assertEqual(m.percentile([3,2,1]), 0)
        self.assertEqual(m.percentile([1,1,2,2,2]), 75)
        # On the grid 1, 3, 5, 7, only the first two 2-day periods are complete.
        sample = m.evidence([9,10,9,12,8,6,9], [1,10,0,-10,5,6,7], 2, 3)
        self.assertEqual(sample["all"], dict(n=2,win=50,median=-15,offsets=2,spread=[0,0],
                                             hits={"3":2,"5":2,"10":2}))
        self.assertEqual(sample["short"], dict(n=1,win=0,median=-50,offsets=1,spread=[-50,-50],
                                               hits={"3":1,"5":1,"10":1}))
        self.assertEqual(sample["long"]["win"], 100)
        self.assertIsNone(sample["flat"]["median"])

    def test_close_breaches_count_once_even_on_recovery(self):
        # Two complete windows, one incomplete. 100 -> 95 -> 95 -> 100,
        # then a 3% loss only on the last close.
        sample = m.evidence([100,95,95,100,101,99,97,80], [10,0,0,-10,0,0,0,0],3,0)
        self.assertEqual(sample["all"]["n"],2)
        self.assertEqual(sample["long"]["hits"],{"3":1,"5":1,"10":0})
        self.assertEqual(sample["short"]["hits"],{"3":1,"5":0,"10":0})
        self.assertEqual(sample["flat"]["n"],0)
        self.assertEqual(sample["all"]["hits"],{"3":2,"5":1,"10":0})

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


class SourceTests(unittest.TestCase):
    now = datetime(2026,12,18,15,tzinfo=timezone.utc)
    aum = ("USD Billions 2nd Qtr 2026 1st Qtr 2026 4th Qtr 2025 "
           "Managed Futures $353.74 $425.5 $364.78 Systematic Traders $325.81 $392.39 $334.25")
    sg = "MTD YTD SG Trend Index -1.57% 12.90% * Estimated performance as of December-18-2026"

    def test_institution_snapshot_units_and_dates(self):
        self.assertEqual(sources.industry(self.aum)["2026Q2"],[353.74,325.81])
        self.assertEqual(sources.benchmark(self.sg),{"2026-12-18":[-1.57,12.9]})
        for bad in ("",self.aum.replace("Billions","Millions"),self.aum.replace("325.81","500")):
            with self.assertRaises(ValueError):
                sources.industry(bad)
        with self.assertRaises(ValueError):
            sources.benchmark(self.sg.replace("SG Trend Index","SG CTA Index"))

    def test_future_matches_exchange_date_and_flags_repeated_volume(self):
        packet = dict(meta=dict(symbol="ES=F",instrumentType="FUTURE",exchangeTimezoneName="America/New_York"),
                      timestamp=[datetime(2026,12,d,2,tzinfo=timezone.utc).timestamp() for d in (16,17,18,19)],
                      indicators={"quote":[{"volume":[120,100,100,987],"close":[6000,6100,6200,6300]}]})
        raw = json.dumps({"chart":{"result":[packet]}})
        result = sources.future(raw,"ES","2026-12-17")
        self.assertEqual(result,dict(date="2026-12-17",symbol="ES",price=6200,volume=100,volumeDate="2026-12-16"))
        with self.assertRaises(ValueError):
            sources.future(raw,"NQ","2026-12-17")
        with self.assertRaises(ValueError):
            sources.future(raw,"ES","2026-12-19")

    def test_reports_incremental_revisions_and_partial_batches(self):
        today = self.now.date()
        old = {(today-timedelta(days=i*7)).isoformat(): [5,6,30] for i in range(1,261)}
        prior = {"tff": {k:old for k in sources.CONTRACTS}}
        before = deepcopy(prior)
        rows = [dict(cftc_contract_market_code=code,report_date_as_yyyy_mm_dd=d+"T00:00:00",
                     lev_money_positions_long="9",lev_money_positions_short="11",open_interest_all="100")
                for _,code in sources.CONTRACTS.values() for d in (today.isoformat(),max(old))]
        self.assertIn("2026-10-27",unquote(sources.reports_url(prior)))
        merged = sources.reports(json.dumps(rows),prior,today)
        self.assertNotIn("SOX",merged)
        self.assertEqual(len(merged["SPX"]),261)
        self.assertEqual(merged["RUT"][max(old)],[9,11,100])
        self.assertEqual(prior,before)
        for bad in (rows[1:],rows[:-2],rows+rows[:1], [dict(rows[0],open_interest_all=1)]+rows[1:]):
            with self.assertRaises(ValueError):
                sources.reports(json.dumps(bad),prior,today)

    def test_comparison_only_matches_dates_and_ignores_long_gaps(self):
        dates = [(self.now.date()-timedelta(days=i)).isoformat() for i in reversed(range(65))]
        nets = [(i%7)**2 for i in range(len(dates))]
        reports = {d:[100-n,100,200] for d,n in zip(dates,nets)}
        for day in dates[10:30]:
            del reports[day]
        result = sources.compare(reports,dates[:-1],nets[:-1])
        self.assertEqual(result["n"],42)
        self.assertEqual(result["correlation"],-1)
        self.assertEqual(result["through"],dates[-2])
        self.assertIsNone(sources.compare(reports,dates,[0]*len(dates))["correlation"])

    def test_reference_failure_isolation_and_date_guard(self):
        model = dict(days=["2026-12-17"],date="2026-12-17",
                     tickers={k:{"exposure":[25]} for k in m.SYMBOLS})
        old = {"sg":{"2026-12-17":[1,2]},"aum":sources.industry(self.aum),"aumChecked":"2026-12-15",
               "tff":{"SPX":{"2026-12-14":[1,2,10]}}}
        before = deepcopy(old)
        def download(url):
            if url == sources.SG:
                return self.sg
            raise OSError
        feeds = sources.refresh(model,old,self.now,download,str)
        self.assertEqual(feeds["failed"],["tff","SPX","NDX","RUT"])
        self.assertEqual(feeds["tff"],old["tff"])
        self.assertEqual(max(feeds["sg"]),"2026-12-18")
        self.assertEqual(old,before)
        self.assertEqual(model["tickers"]["SPX"]["exposure"],[25])
        stale = sources.refresh(model,feeds,self.now,lambda url:self.sg.replace("18-","14-"),str)
        self.assertIn("sg",stale["failed"])
        self.assertEqual(stale["sg"],feeds["sg"])

    def test_aum_checked_on_first_available_run_and_after_failure(self):
        model = {"date":"2026-12-17"}
        old = {"aum":sources.industry(self.aum),"aumChecked":"2026-12-11"}
        calls = []
        def get(url):
            if url == sources.AUM:
                calls.append(url)
                if len(calls)>1:
                    return self.aum
            raise OSError
        first = sources.refresh(model,old,self.now,get,str)
        self.assertIn("aum",first["failed"])
        second = sources.refresh(model,first,self.now,get,str)
        self.assertEqual(second["aumChecked"],"2026-12-18")
        sources.refresh(model,second,self.now+timedelta(days=1),get,str)
        self.assertEqual(len(calls),2)


if __name__ == "__main__":
    unittest.main()
