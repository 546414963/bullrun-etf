"""十只宽基 ETF 分时成交监控。仅在收盘后归档，不采集或推断交易账户。"""
import json
import math
import time
from collections import defaultdict
from datetime import date
from statistics import median

ARCHIVE = "window.ETF_PULSE = "
SLOTS = [f"{t//60:02d}{t%60:02d}" for start in (570, 780)
         for t in range(start + 5, start + 121, 5)]
LOOKBACK, CALIBRATION = 20, 40
QUANTILES = (.99, .995, .999)
WARMUP = LOOKBACK + CALIBRATION


def quantile(ordered, q):
    pos = (len(ordered) - 1) * q
    lo = int(pos)
    return ordered[lo] + (ordered[lo+1] - ordered[lo]) * (pos-lo)


def score(rows):
    """按同一基金、同一时段比较。阈值只使用待测日前已知数据。"""
    ratios = []
    for i, row in enumerate(rows):
        if i < LOOKBACK:
            continue
        base = [median(slot) for slot in zip(*(r["a"] for r in rows[i-LOOKBACK:i]))]
        if min(base) <= 0:
            raise ValueError("分时基准成交额不足")
        if i >= WARMUP:
            history = sorted(x for day in ratios[-CALIBRATION:] for x in day)
            row["limits"] = [round(quantile(history, q), 6) for q in QUANTILES]
        ratios.append([v / m for v, m in zip(row["a"], base)])


def observed(ticks):
    """腾讯累计成交额转 48 个 5 分钟桶。首桶含开盘集合竞价，15:00 后不计入。"""
    stamp = {}
    for line in ticks:
        t, price, _, amount, *_ = line.split()
        if t in SLOTS or t == "0930":
            stamp[t] = (round(float(price)*1000), round(float(amount)))
    prices = [stamp["0930"][0]]
    amounts = []
    previous = 0
    for t in SLOTS:
        price, cumulative = stamp[t]
        if cumulative < previous or price <= 0:
            raise ValueError("分时累计成交额或价格异常")
        amounts.append(cumulative-previous)
        prices.append(price)
        previous = cumulative
    return {"a": amounts, "p": prices, "actual": True}


def estimated(bars, turnover):
    """早期只有新浪 5 分钟价量。用 OHLC 均价×量作权重，按日实际成交额校准。"""
    if [b["day"][11:16].replace(":", "") for b in bars] != SLOTS:
        raise ValueError("缺少分时数据，不能用零代替")
    weights = [int(b["volume"]) * sum(float(b[k]) for k in ("open","high","low","close")) / 4 for b in bars]
    if not turnover > 0 or abs(sum(weights)/turnover - 1) > .05:
        raise ValueError("分时估算与日成交额偏差超过 5%")
    total = sum(weights)
    amounts = [round(w * turnover / total) for w in weights]
    amounts[weights.index(max(weights))] += round(turnover) - sum(amounts)
    prices = [bars[0]["open"]] + [b["close"] for b in bars]
    return {"a": amounts, "p": [round(float(v)*1000) for v in prices], "actual": False}


def validate(data):
    days, series = data["days"], data["series"]
    if (len(series) != 10 or not days or days != sorted(set(days)) or days[-1] != data["config"]["latest"]
            or data.get("lookback") != LOOKBACK or data.get("calibration") != CALIBRATION
            or len(days) <= WARMUP or data["slots"] != SLOTS or data["warmup"] != WARMUP):
        raise ValueError("分时监控日期或样本异常")
    for day in days:
        date.fromisoformat(day)
    for code, rows in series.items():
        if len(rows) != len(days):
            raise ValueError(f"{code} 分时日期不完整")
        for i, r in enumerate(rows):
            if (len(r["a"]) != 48 or len(r["p"]) != 49 or type(r["actual"]) is not bool
                    or any(type(v) is not int or v < 0 for v in r["a"]) or sum(r["a"]) <= 0
                    or any(type(v) is not int or v <= 0 for v in r["p"])):
                raise ValueError(f"{code} {days[i]} 分时数据异常")
            if i >= WARMUP:
                limits = r["limits"]
                if (len(limits) != 3 or sorted(limits) != limits
                        or not all(math.isfinite(v) and v > 0 for v in limits)):
                    raise ValueError(f"{code} {days[i]} 分位异常")


class Quotes:
    def recent(self, symbol):
        import requests
        res = requests.get("https://web.ifzq.gtimg.cn/appstock/app/day/query",
                           params={"code": symbol}, timeout=(5, 12))
        res.raise_for_status()
        records = res.json()["data"][symbol]["data"]
        return {date.fromisoformat(r["date"]).isoformat(): r["data"] for r in records}

    def older(self, symbol):
        import requests
        import akshare as ak
        res = requests.get("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData",
                           params={"symbol":symbol, "scale":5, "ma":"no", "datalen":5000}, timeout=(6, 20))
        res.raise_for_status()
        bars = defaultdict(list)
        for row in res.json():
            bars[row["day"][:10]].append(row)
        daily = ak.fund_etf_hist_sina(symbol=symbol)
        return bars, {str(day): float(v) for day, v in zip(daily["date"], daily["amount"])}


def collect(official, previous, quotes):
    codes = official["config"]["codes"]
    calendar = [r["date"] for r in official["series"]["TOTAL"]]
    old = previous.get("days", [])
    if old and set(previous["series"]) != set(codes):
        raise ValueError("分时存档与官军基金名单不一致")
    if old and calendar[:calendar.index(old[-1])+1][-len(old):] != old:
        raise ValueError("分时交易日历回退或历史变动")
    if old and old[-1] == calendar[-1] and all(rows[-1]["actual"] for rows in previous["series"].values()):
        return previous
    # 保存最近一年可评分记录及基准窗口。首批仅能取回 104 个完整交易日。
    days = [d for d in calendar if d >= old[0]][-(252+WARMUP):] if old else calendar[-104:]
    result = {"config":{"latest": days[-1]}, "days":days, "slots":SLOTS, "series":{},
              "warmup":WARMUP, "lookback":LOOKBACK, "calibration":CALIBRATION}
    for code in codes:
        closes = {r["date"]:r["close"] for r in official["series"][code]}
        old_rows = dict(zip(old, previous.get("series", {}).get(code, [])))
        symbol = ("sh" if code.startswith("5") else "sz") + code
        time.sleep(.35)
        recent = quotes.recent(symbol)
        bars = None
        rows = []
        for day in days:
            row = old_rows.get(day)
            if day in recent and (not row or not row["actual"]):
                row = observed(recent[day])
            elif row is None:
                if day == days[-1]:
                    raise ValueError(f"{code} {day} 尚无当日分时实额")
                if bars is None:
                    bars, turnover = quotes.older(symbol)
                row = estimated(bars[day], turnover[day])
            if row["p"][-1] != round(closes[day]*1000):
                raise ValueError(f"{code} {day} 分时和日线收盘价不一致")
            rows.append(dict(row))
        score(rows)
        result["series"][code] = rows
    validate(result)
    return result


def build(path, quotes=None):
    raw = path.with_name("data_etf_official.js").read_text(encoding="utf-8")
    official = json.loads(raw.split("=", 1)[1].strip().removesuffix(";"))
    previous = {}
    if path.exists():
        raw = path.read_text(encoding="utf-8").strip()
        previous = json.loads(raw.removeprefix(ARCHIVE).removesuffix(";"))
        validate(previous)
    data = collect(official, previous, quotes or Quotes())
    validate(data)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(ARCHIVE + json.dumps(data, separators=(",", ":"), allow_nan=False) + ";", encoding="utf-8")
    tmp.replace(path)
    print("分时成交", data["days"][-1], len(data["days"]), "个交易日")
