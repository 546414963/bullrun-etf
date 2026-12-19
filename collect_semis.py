"""Build the public semiconductor dashboard. --local adds internal research in _ref only."""
import argparse
import csv
import html
import io
import json
import math
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
import collect_buybacks
import cta_model
import cta_sources
from trading_calendar import refresh_nyse, us_sessions

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "web/data_semis.js"
PRIVATE = ROOT / "_ref/semis-local.js"
TICKERS = ("NVDA", "AMD", "TSM", "AVGO", "MU")
MARKET = ("SOX", "NDX", *TICKERS)
CLOUD = ("MSFT", "GOOGL", "AMZN", "META")
GPUS = ("H100", "H200", "B200", "B300", "MI300X")
YAHOO = "https://finance.yahoo.com/quote/{}/analysis/"
PRICES = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=10y&interval=1d"
GPU = "https://getdeploying.com/dataset/gpu-prices/weekly.csv"
CFTC = ("https://publicreporting.cftc.gov/resource/gpe5-46if.json?"
        "cftc_contract_market_code=20974%2B&$order=report_date_as_yyyy_mm_dd%20DESC")
OFR = "https://www.financialresearch.gov/financial-stress-index/data/fsi.csv"
TIPS = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
        "daily-treasury-rates.csv/{0}/all?type=daily_treasury_real_yield_curve"
        "&field_tdr_date_value={0}&page&_format=csv")
CF = "https://stockanalysis.com/stocks/{}/financials/cash-flow-statement/?p=quarterly"
LIUM = "https://lium.io/api/public/v1/stats"


def download(url):
    r = requests.get(url, timeout=(8, 35), headers={"User-Agent": "Mozilla/5.0 CycWatch/1.0"})
    r.raise_for_status()
    return r.content.decode("utf-8-sig")


def number(x):
    n = float(x)
    if not math.isfinite(n):
        raise ValueError("nonfinite observation")
    return n


def table(page):
    clean = re.sub(r"<(script|style)\b.*?</\1>", "", page, flags=re.S | re.I)
    return " ".join(html.unescape(re.sub("<[^>]*>", " ", clean)).split())


def weekly(text, today):
    # Each provider gets one vote. Never treat sparse quotes or the current week as settled.
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        chip = r["gpu_slug"].split("-")[-1].upper()
        if chip not in GPUS or r["gpu_slug"] not in ("amd-mi300x", "nvidia-" + chip.lower()):
            continue
        week = date.fromisoformat(r["date"])
        if week.weekday() or week + timedelta(days=7) > today:
            continue
        kind = r["billing_type"]
        count = int(r["provider_count"])
        if count < 3 or not r["provider_median_price"]:
            continue
        if kind == "ON_DEMAND":
            col = 0
        elif kind == "RESERVATION" and r["reservation_months"] == "12":
            col = 2
        else:
            continue
        price = number(r["provider_median_price"])
        if price <= 0:
            raise ValueError("invalid quote")
        row = out.setdefault(r["date"], {}).setdefault(chip, [None] * 4)
        row[col:col+2] = [price, count]
    return out


def prices(text, symbol, now):
    packet = json.loads(text)["chart"]["result"][0]
    if packet["meta"]["symbol"] != symbol:
        raise ValueError("wrong ticker")
    # Deliberate one-session delay until midnight in New York, including early closes.
    ny = ZoneInfo("America/New_York")
    today = now.astimezone(ny).date()
    out = {}
    for stamp, value in zip(packet["timestamp"], packet["indicators"]["quote"][0]["close"], strict=True):
        day = datetime.fromtimestamp(stamp, ny).date()
        if day < today and value is not None and number(value) > 0:
            out[day.isoformat()] = value
    return out


def trading_prices(series, nyse, through):
    """价格只取共同上市区间内的真实交易日，禁止用交集悄悄删掉漏采日。"""
    first = max(min(rows) for rows in series.values())
    days = us_sessions(first, through, nyse)
    result = {}
    for symbol, rows in series.items():
        missing = set(days) - rows.keys()
        if missing:
            raise ValueError(f"{symbol} missing trading dates: {sorted(missing)[:5]}")
        result[symbol] = {d: rows[d] for d in days}
    return result


def pct(a, b):
    return 100 * (a / b - 1)


def describe(values):
    if not values:
        return None
    ordered = sorted(values)
    def quantile(p):
        i = p * (len(ordered) - 1)
        a = ordered[int(i)]
        return round(a + (i - int(i)) * (ordered[math.ceil(i)] - a), 2)
    return dict(n=len(ordered), win=round(sum(v > 0 for v in ordered) * 100 / len(ordered), 1),
                q1=quantile(.25), median=quantile(.5), q3=quantile(.75))


def history(x, bench, days):
    """Use fixed non-overlapping forward windows ending by the latest close.
    Features use only the prior 20 sessions. No EPS or GPU backfill in the signal.
    """
    def state(i):
        absolute = x[i] / x[i-20]
        return (absolute >= 1, absolute >= bench[i] / bench[i-20])
    last = len(days) - 1
    current = state(last)
    result = {}
    for h in (5, 20, 60):
        starts = range(last-h, 19, -h)
        sample = [(i, pct(x[i+h], x[i])) for i in starts]
        match = [(i, v) for i, v in sample if state(i) == current]
        # Sensitivity to sampling day. The alternate grids overlap each other; never pool their counts.
        edges = []
        for offset in range(h):
            grid = range(last-h-offset, 19, -h)
            baseline = [pct(x[i+h], x[i]) for i in grid]
            selected = [v for i, v in zip(grid, baseline) if state(i) == current]
            if len(selected) >= 10:
                edges.append(round(describe(selected)["median"] - describe(baseline)["median"], 2))
        result[h] = dict(base=describe([v for _, v in sample]), similar=describe([v for _, v in match]),
                         edge=[min(edges), max(edges)] if edges else None,
                         cases=[[days[i], days[i+h], round(v, 2)] for i, v in match])
    return result


def market(series):
    days = sorted(set.intersection(*(set(series[k]) for k in MARKET)))
    if len(days) < 2000 or any(days[-1] != max(series[k]) for k in MARKET):
        raise ValueError("quotes incomplete or latest dates differ")
    rows = {k: [series[k][d] for d in days] for k in MARKET}
    # Publish calculated performance, not the vendor's raw quote archive.
    out = {}
    for k, x in rows.items():
        lookback = x[-252:]
        out[k] = dict(day=round(pct(x[-1], x[-2]), 2), month=round(pct(x[-1], x[-21]), 2),
                      relative=round(pct(x[-1], x[-21]) - pct(rows["NDX"][-1], rows["NDX"][-21]), 2),
                      drawdown=round(pct(x[-1], max(lookback)), 2),
                      peak=days[-252:][lookback.index(max(lookback))],
                      ahead=history(x, rows["NDX"], days) if k != "NDX" else {},
                      performance=[round(100 * v / x[-756], 4) for v in x[-756:]])
    return {"date": days[-1], "from": days[0], "days": days[-756:], "tickers": out}


def estimates(text):
    s = table(text).split("EPS Trend", 1)[1].split("Growth Estimates", 1)[0]
    year = re.search(r"Next Year \((\d{4})\)", s)[1]
    def read(tag):
        val = s.split(tag + " ", 1)[1].split()[3]
        return None if val in ("-", "--", "—", "N/A") else number(val.replace(",", ""))
    vals = [read(k) for k in ("Current Estimate", "7 Days Ago", "30 Days Ago", "90 Days Ago")]
    up, down = read("Up Last 30 Days"), read("Down Last 30 Days")
    if not vals[0] or vals[0] < 0 or not vals[2] or vals[2] < 0:
        raise ValueError("unusable EPS comparison")
    def revision(n):
        return round(pct(vals[0], n), 2) if n and n > 0 else None
    breadth = None if up is None or down is None or not up + down else round(100*(up-down)/(up+down), 1)
    return dict(year=year, week=revision(vals[1]), month=revision(vals[2]), quarter=revision(vals[3]),
                breadth=breadth), vals + [up, down]


def cashflow(text):
    s = table(text)
    dates = re.findall(r"[A-Z][a-z]{2} \d{1,2}, 20\d\d", s.split("Period Ending ", 1)[1].split("Operating Cash Flow")[0])
    def amounts(tag):
        return [int(v.replace(",", "")) for v in s.split(tag + " ", 1)[1].split()[:len(dates)]]
    rows = {}
    for d, op, cap in zip(dates, amounts("Operating Cash Flow"), amounts("Capital Expenditures"), strict=True):
        end = datetime.strptime(d, "%b %d, %Y")
        if cap >= 0 or end.month % 3:
            raise ValueError("unexpected cash flow format")
        rows[f"{end.year}Q{end.month//3}"] = [op, -cap]
    if len(rows) < 8:
        raise ValueError("short cash flow history")
    return rows


def positions(text):
    return {date.fromisoformat(r["report_date_as_yyyy_mm_dd"][:10]).isoformat():
            [int(r["lev_money_positions_long"]), int(r["lev_money_positions_short"])]
            for r in json.loads(text) if r["cftc_contract_market_code"] == "20974+"}


def rates(text):
    return {datetime.strptime(r["Date"], "%m/%d/%Y").date().isoformat(): number(r["10 YR"])
            for r in csv.DictReader(io.StringIO(text)) if r["10 YR"] not in ("N/A", "")}


def credit(text):
    return {date.fromisoformat(r["Date"]).isoformat(): number(r["Credit"]) for r in csv.DictReader(io.StringIO(text))
            if r["Date"] >= "2024-01" and r["Credit"]}


def lium(text):
    j = json.loads(text)
    util = {r["day"]: number(r["utilisation"]) for r in j["utilisation_daily"]}
    # Throughput includes complete UTC days only. Utilisation also includes the live partial day.
    return {date.fromisoformat(r["day"]).isoformat(): [util[r["day"]], number(r["gpu_hours"]), number(r["gmv_usd"])]
            for r in j["throughput"]["daily"]
            if r["day"] in util and r["day"] < j["generated_at"][:10] and 0 <= util[r["day"]] <= 1}


def load(path):
    if not path.exists():
        return {}
    return json.loads(path.read_text("utf-8").split("=", 1)[1].strip().rstrip(";"))


def save(path, name, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(f"window.{name} = " + json.dumps(data, ensure_ascii=False, allow_nan=False,
                                                   separators=(",", ":")) + ";", "utf-8")
    tmp.replace(path)


def preview():
    """Keep licensed research outside the Pages upload directory, even during development."""
    dest = PRIVATE.parent / "semis-demo"
    shutil.copytree(PUBLIC.parent, dest, dirs_exist_ok=True)
    shutil.copy2(PRIVATE, dest / PRIVATE.name)
    page = dest / "semis.html"
    shutil.copytree(PUBLIC.parent, dest / "public", dirs_exist_ok=True)
    script = '<script defer src="semis.js'
    page.write_text(page.read_text("utf-8").replace(
        script, '<script defer src="semis-local.js"></script>\n' + script), "utf-8")


def collect(old, now, get=download, local=None):
    today = now.date()
    jobs = {"gpu": (GPU, lambda t: weekly(t, today)), "positions": (CFTC, positions), "credit": (OFR, credit)}
    # Fetch historical years only on first build. Include December during the January rollover.
    for year in range(today.year-2 if not old.get("rates") else today.year-int(today.month == 1), today.year+1):
        jobs[f"rates{year}"] = (TIPS.format(year), rates)
    for k in MARKET:
        symbol = "^" + k if k in ("SOX", "NDX") else k
        jobs["price"+k] = (PRICES.format(symbol.replace("^", "%5E")), lambda t, s=symbol: prices(t, s, now))
    # Reuse NDX and SOX. An unavailable small-cap or S&P feed must not block the chip dashboard.
    for k, symbol in cta_model.SYMBOLS.items():
        if k not in MARKET:
            jobs["price"+k] = (PRICES.format(symbol.replace("^", "%5E")), lambda t, s=symbol: prices(t, s, now))
    for k in TICKERS:
        jobs["eps"+k] = (YAHOO.format(k), estimates)
    for k in CLOUD:
        jobs["cf"+k] = (CF.format(k.lower()), cashflow)
    if local is not None:
        jobs["lium"] = (LIUM, lium)
    errors = []
    def run(key):
        url, parse = jobs[key]
        try:
            rows = parse(get(url))
            if not rows:
                raise ValueError("empty result")
            return key, rows
        except Exception as e:
            print(key, type(e).__name__, str(e)[:120])
            return key, None
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(run, jobs))
    data = {**old, "eps": dict(old.get("eps", {})), "cloud": dict(old.get("cloud", {}))}
    for key, rows in results.items():
        if rows is None:
            if key != "lium":
                errors.append(key)
            continue
        if key.startswith("eps"):
            ticker = key[3:]
            data["eps"][ticker] = dict(rows[0], date=today.isoformat())
            if local is not None:
                local.setdefault("eps", {})[ticker] = dict(values=rows[1], date=today.isoformat(), year=rows[0]["year"])
        elif key.startswith("cf"):
            ticker = key[2:]
            data["cloud"][ticker] = {**data["cloud"].get(ticker, {}), **rows}
        elif key == "lium":
            local["lium"] = {**local.get("lium", {}), **rows}
        elif key == "gpu":
            combined = dict(old.get("gpu", {}))
            for d, chips in rows.items():
                # A weekly response may contain only one of the two billing terms.
                week = dict(combined.get(d, {}))
                for chip, quote in chips.items():
                    prior = week.get(chip, [None] * 4)
                    week[chip] = [v if v is not None else old_v
                                  for v, old_v in zip(quote, prior, strict=True)]
                combined[d] = week
            data[key] = combined
        elif not key.startswith("price"):
            name = "rates" if key.startswith("rates") else key
            data[name] = {**data.get(name, {}), **rows}
    ny_day = now.astimezone(ZoneInfo("America/New_York")).date()
    through = (ny_day - timedelta(days=1)).isoformat()
    nyse = refresh_nyse(old.get("nyseCalendar"), ny_day.isoformat(), get)
    data["nyseCalendar"] = nyse
    if all(results["price"+k] for k in MARKET):
        try:
            series = trading_prices({k: results["price"+k] for k in MARKET}, nyse, through)
            fresh = market(series)
            if fresh["date"] < old.get("market", {}).get("date", ""):
                raise ValueError("market date regressed")
            data["market"] = fresh
            if local is not None:
                local["quotes"] = dict(date=fresh["date"], close={k: v[fresh["date"]] for k,v in series.items()})
        except ValueError as exc:
            print(exc)
            errors.append("market")
    quotes = {k: results["price"+k] for k in cta_model.SYMBOLS}
    if all(quotes.values()):
        try:
            prior = old.get("cta", {})
            model = cta_model.build(trading_prices(quotes, nyse, through), now, prior)
            model["reference"] = cta_sources.refresh(model, prior.get("reference", {}), now, get, table)
            errors.extend("cta-"+key for key in model["reference"]["failed"])
            data["cta"] = model
        except (ValueError, ArithmeticError) as exc:
            print(exc)
            errors.append("cta")
    for k in ("market", "eps", "cloud", "gpu", "positions", "credit", "rates"):
        if not data.get(k):
            raise ValueError("missing baseline for " + k)
    common = sorted(set.intersection(*(set(data["cloud"][k]) for k in CLOUD)))
    quarter_ids = [int(q[:4])*4 + int(q[-1]) for q in common]
    if len(common) < 8 or any(b != a+1 for a, b in zip(quarter_ids, quarter_ids[1:])):
        raise ValueError("missing common quarter")
    if any(len(data[k]) < 21 for k in ("credit", "rates", "positions")):
        raise ValueError("insufficient history")
    data["buybacks"] = collect_buybacks.refresh(old.get("buybacks", {}), now, get)
    for symbol, item in data["buybacks"].items():
        errors.extend(f"{symbol} 回购{source}" for source in item["failed"])
    data["failed"] = sorted(errors)
    data["checked"] = now.isoformat(timespec="seconds")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", action="store_true", help="Include private data outside web/")
    args = parser.parse_args()
    local = load(PRIVATE) if args.local else None
    data = collect(load(PUBLIC), datetime.now(timezone.utc), local=local)
    if local is not None:
        PRIVATE.parent.mkdir(exist_ok=True)
        save(PRIVATE, "SEMIS_LOCAL", local)
    save(PUBLIC, "SEMIS", data)
    if local is not None:
        preview()
    print("US close", data["market"]["date"], "GPU", max(data["gpu"]), "CFTC", max(data["positions"]))
    if data["failed"]:
        print("::warning::Retained previous observations for", ", ".join(data["failed"]))
