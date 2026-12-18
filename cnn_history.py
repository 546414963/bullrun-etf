"""云端整理 CNN 交易日序列。发布只合并存档，只有采集任务可请求历史补源。"""
import csv
import math
from statistics import fmean

from trading_calendar import us_sessions


PRICES = (
    ("market_momentum_sp500", "SP500", "market_momentum_sp125", 125),
    ("market_volatility_vix", "VIXCLS", "market_volatility_vix_50", 50),
)


def fred_closes(code, missing, get):
    url = (f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={code}"
           f"&cosd={min(missing)}&coed={max(missing)}")
    result = {}
    try:
        for row in csv.DictReader(get(url).splitlines()):
            day = row["observation_date"]
            if day in missing and row[code] not in ("", "."):
                value = float(row[code])
                if math.isfinite(value) and value > 0:
                    result[day] = {"date": day, "value": value, "source": "FRED:" + code}
    except (OSError, ValueError, KeyError, TypeError, csv.Error) as exc:
        print(f"FRED {code} 历史补源失败 ({type(exc).__name__})")
    return result


def prepare_history(data, *, seed=None, get=None):
    # 保留 CNN 的非交易日快照，但所有历史图、排名、明细和 CSV 共用交易日列表。
    if seed and not data.get("nyseCalendar") and seed.get("nyseCalendar"):
        data["nyseCalendar"] = seed["nyseCalendar"]
    indicators = data["indicators"]
    dates = {r["date"] for r in data["history"]}
    for block in indicators.values():
        dates.update(r["date"] for r in block.get("series", []))
    days = us_sessions(min(dates), max(dates), data.get("nyseCalendar"))
    data["tradingDays"] = days
    for key, code, average, window in PRICES:
        if not indicators.get(key, {}).get("series") or average not in indicators:
            continue
        prices = {r["date"]: r for r in indicators[key]["series"] if r.get("value") is not None}
        means = {r["date"]: r for r in indicators[average].get("series", []) if r.get("value") is not None}
        if not prices:
            continue
        first, last = min(prices), max(prices)
        # 只补两次真实报价之间的空缺，盘前、未发布的最新行情不填。
        missing = {d for d in days if first < d < last and d not in prices}
        if seed and missing:
            for row in seed["indicators"].get(key, {}).get("series", []):
                if row["date"] in missing and row.get("source") == "FRED:" + code:
                    prices[row["date"]] = row
            missing.difference_update(prices)
        if get and missing:
            prices.update(fred_closes(code, missing, get))
        for i, day in enumerate(days):
            if day in means or day not in prices or i+1 < window:
                continue
            period = days[i+1-window:i+1]
            if all(d in prices for d in period):
                value = fmean(prices[d]["value"] for d in period)
                means[day] = {"date": day, "value": round(value, 4), "source": f"SMA{window}"}
        indicators[key]["series"] = [prices[d] for d in sorted(prices)]
        indicators[average]["series"] = [means[d] for d in sorted(means)]
