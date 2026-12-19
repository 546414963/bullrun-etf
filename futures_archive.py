"""按中金所实际挂牌月份归档收盘价、最近交易日的同分钟指数与期指。"""
import argparse
import json
import math
import time
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from email.utils import parsedate_to_datetime
from pathlib import Path

from futures_calendar import CONFIRMED_THROUGH, contracts, expiry_estimated, generate_calendar

WEB = Path(__file__).resolve().parent / "web"
TARGET = WEB / "data_etf_futures.js"
INDEX = {"IC": "sh000905", "IM": "sh000852", "IF": "sh000300"}
TIMES = [f"{minute//60:02d}:{minute%60:02d}" for start in (570, 780)
         for minute in range(start + 1, start + 121)]
MINUTE_END = dict(zip(["09:30", *TIMES[:119], "13:00", *TIMES[120:-1]], TIMES, strict=True))
PREFIX = "window.FUTURES_ARCHIVE = "


def read_js(path):
    return json.loads(path.read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))


def price(raw):
    value = Decimal(str(raw))
    if not value.is_finite() or value <= 0:
        raise ValueError("报价无效")
    return float(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def parse(rows, minute):
    result = {}
    for row in rows:
        stamp = row.get("day") or row["d"]
        key = stamp[:16 if minute else 10]
        if minute and key[11:] not in TIMES:
            continue
        result[key] = price(row["close"] if "close" in row else row["c"])
    if not result:
        raise ValueError("空行情")
    return result


def parse_supplement(symbol, data):
    """腾讯指数与本档案均标结束时刻。新浪分时明细按分钟开始时刻标记。"""
    result = {}
    if symbol in INDEX.values():
        for group in data["data"][symbol]["data"]:
            d = group["date"]
            day = date.fromisoformat(f"{d[:4]}-{d[4:6]}-{d[6:]}").isoformat()
            for line in group["data"]:
                t, value, *_ = line.split()
                stamp = f"{t[:2]}:{t[2:]}"
                if stamp in TIMES:
                    result[f"{day} {stamp}"] = price(value)
    else:
        for rows in data:
            if not rows:
                continue
            day = date.fromisoformat(rows[0][6]).isoformat()
            for t, value, *_ in rows:
                if t in MINUTE_END:
                    result[f"{day} {MINUTE_END[t]}"] = price(value)
    return result


def fill_gaps(day, rows, col, alternate):
    """用同标的同日已知点验证分时时标，错位或缺失则保留空值。"""
    paired = [(row[col], alternate[f"{day} {row[0]}"]) for row in rows[:-1]
              if row[col] is not None and f"{day} {row[0]}" in alternate]
    if len(paired) < 20 or sum(a == b for a, b in paired) < .8 * len(paired):
        return
    for row in rows[:-1]:
        if row[col] is None:
            row[col] = alternate.get(f"{day} {row[0]}")


class QuotePaused(RuntimeError):
    """本次盘后任务停止访问该行情源，不再切换同源接口重试。"""


def retry_seconds(value):
    text = (value or "").strip()
    if text.isascii() and text.isdecimal():
        return max(1, int(text)) if len(text) < 12 else math.inf
    try:
        return max(1, math.ceil(parsedate_to_datetime(text).timestamp() - time.time()))
    except (TypeError, ValueError, OverflowError, OSError):
        return 60


class Quotes:
    def __init__(self, cache=None):
        import requests
        self.http = requests.Session()
        self.paused = set()
        self.wait_budget = 60
        self.cache = cache
        if cache:
            cache.mkdir(parents=True, exist_ok=True)
        self.loaded = {}

    def request(self, url, params, timeout):
        source = "腾讯" if "gtimg.cn/" in url else "新浪"
        if source in self.paused:
            raise QuotePaused(f"{source}本轮已暂停")
        time.sleep(1 if source == "腾讯" else .18)
        response = self.http.get(url, params=params, timeout=timeout)
        if response.status_code == 429:
            # GitHub 的期指步骤限时 4 分钟，等待总计不超过 60 秒，超出时留待后续补采。
            wait = retry_seconds(response.headers.get("Retry-After"))
            if wait <= self.wait_budget:
                self.wait_budget -= wait
                time.sleep(wait)
                response = self.http.get(url, params=params, timeout=timeout)
        if response.status_code in (403, 429):
            self.paused.add(source)
            raise QuotePaused(f"{source}行情 HTTP {response.status_code}，本轮停止请求")
        response.raise_for_status()
        return response

    def get(self, symbol, minute=False):
        key = f"{symbol}-{'m' if minute else 'd'}"
        if key not in self.loaded:
            file = self.cache / (key + ".json") if self.cache else None
            if file and file.exists():
                self.loaded[key] = json.loads(file.read_text(encoding="utf-8"))
            else:
                result = self.fetch(symbol, minute)
                self.loaded[key] = result
                if file:
                    file.write_text(json.dumps(result), encoding="utf-8")
        return self.loaded[key]

    def supplement(self, symbol):
        key = symbol + "-supplement"
        if key not in self.loaded:
            if symbol in INDEX.values():
                url = "https://web.ifzq.gtimg.cn/appstock/app/day/query"
                params = {"code": symbol}
            else:
                url = "https://stock2.finance.sina.com.cn/futures/api/json.php/InnerFuturesNewService.getFourDaysLine"
                params = {"symbol": symbol}
            try:
                response = self.request(url, params, timeout=8)
                self.loaded[key] = parse_supplement(symbol, response.json())
            except (QuotePaused, OSError, ValueError, TypeError, KeyError, IndexError, AttributeError, ArithmeticError) as exc:
                print(f"{symbol} 补充分时不可用，保留缺口 ({type(exc).__name__})")
                self.loaded[key] = {}
        return self.loaded[key]

    def fetch(self, symbol, minute):
        spot = symbol.startswith("sh")
        if spot:
            url = "https://quotes.sina.cn/cn/api/openapi.php/CN_MarketDataService.getKLineData"
            params = dict(symbol=symbol, scale=1 if minute else 240, ma="no", datalen=1500 if minute else 300)
        else:
            url = "https://stock2.finance.sina.com.cn/futures/api/json.php/InnerFuturesNewService."
            url += "getFewMinLine" if minute else "getDailyKLine"
            params = {"symbol": symbol}
            if minute:
                params["type"] = 1
        for attempt in range(2):
            if attempt:
                time.sleep(1)
            try:
                response = self.request(url, params, timeout=9)
                data = response.json()
                return parse(data["result"]["data"] if spot else data, minute)
            except (OSError, ValueError, TypeError, KeyError) as error:
                if attempt:
                    raise ValueError(f"{symbol} 行情读取失败") from error


def validate(data, *, check_closes=True):
    days = data["days"]
    if not days or days != sorted(set(days)) or days[-1] != data["config"]["latest"]:
        raise ValueError("期指日期错误")
    if set(days) != set(data["daily"]) or days[-1] not in data["minutes"]:
        raise ValueError("缺期指行情")
    if data["calendarEnd"] < days[-1] or not set(data["minutes"]).issubset(days):
        raise ValueError("交易日覆盖错误")
    calendar = generate_calendar(days[0], data["calendarEnd"])
    if list(data["contracts"]) != calendar["days"] or data["expiries"] != calendar["expiries"]:
        raise ValueError("合约日历错误")
    for day, months in data["contracts"].items():
        if months != contracts(day):
            raise ValueError(f"{day} 合约月份错误")

    def check(row, allow_gap=False):
        if len(row) != 5 or any(not (allow_gap and x is None) and
                                (type(x) not in (float, int) or not math.isfinite(x) or not 0 < x < 1000000)
                                for x in row):
            raise ValueError("期指价格无效")

    for day in days:
        if day not in data["contracts"] or set(data["daily"][day]) != set(INDEX):
            raise ValueError(f"{day} 缺指数")
        for code in INDEX:
            check(data["daily"][day][code])
            if day in data["minutes"]:
                rows = data["minutes"][day][code]
                if [r[0] for r in rows] != TIMES:
                    raise ValueError("分钟轴无效")
                for row in rows:
                    check(row[1:], True)
                if check_closes and rows[-1][1:] != data["daily"][day][code]:
                    raise ValueError(f"{day} {code} 15:00 分时与日线收盘价不一致")
                if any(sum(r[i] is not None for r in rows) < 230 for i in range(1, 6)):
                    raise ValueError(f"{day} {code} 分钟行情不足")


def build(days, old, quotes):
    end = min(CONFIRMED_THROUGH, (date.fromisoformat(days[-1]) + timedelta(days=100)).isoformat())
    calendar = generate_calendar(days[0], end)
    series = {d: contracts(d) for d in calendar["days"]}
    daily = {d: row for d, row in old.get("daily", {}).items() if d in days}
    minutes = {d: {code: [r.copy() for r in rows] for code, rows in frame.items()}
               for d, frame in old.get("minutes", {}).items() if d in days[-5:]}
    for day in reversed(days[-4:]):
        if day in minutes:
            continue
        frame = {}
        for code, spot in INDEX.items():
            columns = [quotes.get(symbol, True) for symbol in [spot, *(code + m for m in series[day])]]
            frame[code] = [[t, *(col.get(f"{day} {t}") for col in columns)] for t in TIMES]
        minutes[day] = frame
    for day in days:
        if day in daily and day not in minutes:
            continue
        daily[day] = {}
        for code, spot in INDEX.items():
            symbols = [spot] + [code + m for m in series[day]]
            # 分钟 K 线的最后一笔可能早于交易所收盘，交割日也使用日线收盘价。
            closes = [quotes.get(s).get(day) for s in symbols]
            if None in closes:
                raise ValueError(f"{day} {code} 缺少收盘价 {closes}")
            daily[day][code] = closes
            if day in minutes:
                rows = minutes[day][code]
                rows[-1] = [TIMES[-1], *closes]
                for col, symbol in enumerate(symbols, 1):
                    if any(row[col] is None for row in rows):
                        fill_gaps(day, rows, col, quotes.supplement(symbol))
    archive = {
        "config": {"latest": days[-1]}, "days": days, "calendarEnd": end,
        "contracts": series, "expiries": calendar["expiries"],
        "estimated": [m for m in calendar["expiries"] if expiry_estimated(m)],
        "daily": daily, "minutes": dict(sorted(minutes.items())),
    }
    validate(archive)
    return archive


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootstrap", action="store_true", help="首份归档可用本地同日缓存")
    args = parser.parse_args()
    days = [r["date"] for r in read_js(WEB / "data_etf_official.js")["series"]["TOTAL"][-252:]]
    old = read_js(TARGET) if TARGET.exists() else {}
    if old:
        # 旧版可能把分钟末值当作日线。先检查结构，再从日线修复已归档的分时日。
        validate(old, check_closes=False)
        complete = all(rows[-1][1:] == old["daily"][day][code] and
                       all(None not in row for row in rows)
                       for day, frame in old["minutes"].items() for code, rows in frame.items())
        if old["days"] == days and complete:
            print("期指归档已是最新", days[-1])
            return
        if old["days"][-1] > days[-1]:
            raise ValueError("拒绝回退期指归档日期")
    cache = WEB.parent / "_ref" / "basis" / days[-1] if args.bootstrap else None
    data = build(days, old, Quotes(cache))
    tmp = TARGET.with_suffix(".tmp")
    tmp.write_text(PREFIX + json.dumps(data, separators=(",", ":"), allow_nan=False) + ";", encoding="utf-8")
    tmp.replace(TARGET)
    print(f"期指归档 {days[0]} 至 {days[-1]}，{len(days)} 个收盘日，{len(data['minutes'])} 个分时日")


if __name__ == "__main__":
    main()
