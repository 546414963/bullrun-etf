"""沪深宽基 ETF 分类监控。校验只依赖标准库，交易日沿用主采集任务。"""
import json
import math
import re
import time
from datetime import date

BENCHMARKS = {
    "沪深300指数": "000300",
    "中证500指数": "000905",
    "中证1000指数": "000852",
    "创业板指数(价格)": "399006",
    "创业板指数": "399006",
    "上证科创板50成份指数": "000688",
}
# 名称只用于缩小首次查询范围，实际分组使用基金档案里的跟踪标的。
CANDIDATE = re.compile(r"^(?:沪深300|中证500|中证1000|科创板?50|创业板指?|300|500|1000)(?:指增|增强|指数增强|指数)?ETF")
# 588940：7月27日登记日收盘后 1 拆 2，交易所已按新份额统计，价格次日除权。
# https://finance.sina.com.cn/roll/2026-07-28/doc-inikhuhs9546253.shtml
SPLITS = {("588940", "2026-07-27"): 2}
# 持有人大会计票日全天停牌，未发布收盘价。https://static.cninfo.com.cn/finalpage/2026-03-31/1225049930.PDF
HALTS = {("159677", "2026-03-31")}
ARCHIVE = "window.ETF_BROAD = "


def point(code, day, units, price, previous):
    """每条记录依次为份、原始收盘价、净申购（亿元）、收盘估算规模（亿元）。"""
    if type(units) is not int or units < 0:
        raise ValueError(f"{code} {day} 份额无效")
    if price is None and (code, day) in HALTS and units == previous:
        return [units, None, 0, None]
    if not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0:
        raise ValueError(f"{code} {day} 缺少有效收盘价")
    factor = SPLITS.get((code, day), 1)
    value = price / factor / 1e8
    flow = None if previous is None else round((units - previous * factor) * value, 8)
    return [units, price, flow, round(units * value, 8)]


def validate(data):
    days = data["days"]
    if len(days) < 2 or days != sorted(set(days)) or days[-1] != data["config"]["latest"]:
        raise ValueError("宽基日期不一致")
    for d in days:
        date.fromisoformat(d)
    groups = set()
    for code, item in data["funds"].items():
        rows = item["points"]
        if (not re.fullmatch("[15][0-9]{5}", code) or not item["name"]
                or BENCHMARKS[item["benchmark"]] != item["index"] or len(rows) != len(days)
                or not isinstance(item["enhanced"], bool) or not any(rows)):
            raise ValueError(f"宽基基金信息异常 {code}")
        if not item.get("retired"):
            groups.add(item["index"])
            if not rows[-1] or rows[-1][3] is None:
                raise ValueError(f"{code} 末日规模不完整")
        previous = None
        for day, row in zip(days, rows):
            if row is None:
                if previous is not None and (not item.get("retired") or day <= item["retired"]):
                    raise ValueError(f"{code} {day} 历史断点")
                continue
            if row != point(code, day, row[0], row[1], previous):
                raise ValueError(f"{code} {day} 净申购或规模不一致")
            previous = row[0]
    if groups != set(BENCHMARKS.values()):
        raise ValueError("宽基类别缺失")


class Market:
    def names(self):
        import akshare as ak
        try:
            df = ak.fund_etf_category_sina(symbol="ETF基金")
            names = {str(c)[-6:]: n for c, n in zip(df["代码"], df["名称"])}
            if len(names) >= 1000:
                return names
        except Exception as exc:
            print(f"新浪名录不可用，切换天天基金 {type(exc).__name__}")
        df = ak.fund_name_em()
        return dict(zip(df["基金代码"], df["基金简称"]))

    def profile(self, code):
        import requests
        res = requests.get(f"https://fundf10.eastmoney.com/jbgk_{code}.html", timeout=(6, 15))
        res.raise_for_status()
        text = res.content.decode("utf-8")
        def field(key):
            found = re.search(key + r"</th>\s*<td[^>]*>(.*?)</td>", text, re.S)
            if not found:
                raise ValueError(f"{code} 无法核实{key}")
            return re.sub("<[^>]+>", "", found[1]).strip()
        return field("跟踪标的"), "增强" in field("基金全称")

    def shares(self, venue, days):
        import akshare as ak
        import requests
        size = 1 if venue == "sh" else 60
        for offset in range(0, len(days), size):
            block = days[offset:offset+size]
            for wait in (0, 30, 60) if venue == "sz" else (0, 3):
                if wait:
                    time.sleep(wait)
                try:
                    start, end = block[0].replace("-", ""), block[-1].replace("-", "")
                    if venue == "sh":
                        df = ak.fund_etf_scale_sse(date=start)
                        key = "统计日期"
                    else:
                        df = ak.fund_scale_daily_szse(start_date=start, end_date=end, symbol="ETF")
                        key = "日期"
                    by_day = {str(d): {str(c).zfill(6): round(v) for c, v in
                                       zip(frame["基金代码"], frame["基金份额"]) if v >= 0}
                              for d, frame in df.groupby(key)}
                    if all(len(by_day.get(d, {})) > 200 for d in block):
                        break
                except (requests.RequestException, ValueError, KeyError) as exc:
                    print(f"{venue} {block[-1]} 份额请求异常 {type(exc).__name__}", flush=True)
            else:
                raise ValueError(f"{venue} 交易所份额表不完整 {block[0]} ~ {block[-1]}")
            for day in block:
                yield day, by_day[day]
            if len(days) > size:
                time.sleep(.55)

    def quotes(self, codes, day):
        """只用明确标明目标日期且已收盘的批量报价。漏跑日用历史日线。"""
        import requests
        result = {}
        for i in range(0, len(codes), 60):
            symbols = ",".join(("sh" if c[0] == "5" else "sz") + c for c in codes[i:i+60])
            try:
                res = requests.get("https://hq.sinajs.cn/list=" + symbols,
                                   headers={"Referer": "https://finance.sina.com.cn/"}, timeout=(6, 12))
                res.raise_for_status()
                for code, content in re.findall(r'hq_str_(?:sh|sz)(\d{6})="([^"]+)"', res.content.decode("gbk")):
                    fields = content.split(",")
                    if len(fields) > 31 and fields[30] == day and fields[31] >= "15:00:00" and float(fields[3]) > 0:
                        result[code] = float(fields[3])
            except (requests.RequestException, ValueError):
                print("批量行情不可用，改用逐只日线")
        return result

    def history(self, code, first, last):
        import akshare as ak
        time.sleep(.35)
        series = ak.fund_etf_hist_sina(symbol=("sh" if code.startswith("5") else "sz") + code)
        return {str(d): float(p) for d, p in zip(series["date"], series["close"])
                if first <= str(d) <= last and p > 0}


def collect(sessions, previous, market):
    """首次取 253 个交易日，此后只追加。新增上市基金按首个交易日开始计入。"""
    prior = previous.get("days", [])
    days = [d for d in sessions if d >= prior[0]] if prior else sessions[-253:]
    if days[:len(prior)] != prior:
        raise ValueError("宽基交易日历回退或变动")
    added = days[len(prior):]
    if not added:
        validate(previous)
        return previous
    old = previous.get("funds", {})
    latest = days[-1]
    snapshots = {venue: dict(market.shares(venue, added)) for venue in ("sh", "sz")}
    listed = snapshots["sh"][latest].keys() | snapshots["sz"][latest].keys()
    names = market.names()
    # 交易所简称可能只有“科创指基”等，需通过扩位简称初筛。
    if len(listed & names.keys()) < .95 * len(listed):
        raise ValueError("ETF 名录覆盖不足，拒绝缩减名单")
    funds = {}
    for code, item in old.items():
        if code in listed:
            continue
        if code in names and not item.get("retired"):
            raise ValueError(f"{code} 仍在行情名录但交易所份额缺失")
        funds[code] = dict(item, retired=item.get("retired", prior[-1]),
                           points=item["points"] + [None] * len(added))
    for code in sorted(listed):
        item = old.get(code)
        name = names.get(code) or (item or {}).get("name", "")
        if not item and not CANDIDATE.match(name):
            continue
        if item and item["name"] == name:
            benchmark, enhanced = item["benchmark"], item["enhanced"]
        else:
            benchmark, enhanced = market.profile(code)
        if benchmark not in BENCHMARKS:
            if item:
                raise ValueError(f"{code} 跟踪标的变化，请核实")
            continue
        funds[code] = dict(name=name, benchmark=benchmark, index=BENCHMARKS[benchmark],
                           enhanced=enhanced, points=list(item["points"]) if item else [])
    active = [c for c, f in funds.items() if not f.get("retired")]
    quotes = market.quotes(active, latest)
    for code in active:
        rows = funds[code]["points"]
        missing = days[len(rows):]
        prices = {} if code not in quotes else {latest: quotes[code]}
        if len(missing) > len(prices):
            prices.update(market.history(code, missing[0], latest))
        if not prices:
            raise ValueError(f"{code} 无上市行情")
        venue = "sh" if code.startswith("5") else "sz"
        shares = snapshots[venue]
        first = min(prices) if not rows else missing[0]
        # 迟到的名录只请求该基金已上市的日期，多个新基金复用同一份额表。
        backfill = [d for d in missing if d >= first and d not in shares]
        if backfill:
            shares.update(market.shares(venue, backfill))
        for day in missing:
            if day < first:
                rows.append(None)
                continue
            prev = rows[-1] if rows else None
            units = shares[day].get(code)
            rows.append(point(code, day, units, prices.get(day), prev[0] if prev else None))
    data = {"config": {"latest": latest}, "days": days, "funds": funds}
    validate(data)
    print(f"宽基 {latest} 共 {len(active)} 只，新增 {len(added)} 个交易日")
    return data


def build(path, sessions, core, market=None):
    previous = {}
    if path.exists():
        raw = path.read_text(encoding="utf-8").strip()
        previous = json.loads(raw.removeprefix(ARCHIVE).removesuffix(";"))
        validate(previous)
    data = collect(sessions, previous, market or Market())
    data["core"] = [code for code in core if code in data["funds"]]
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(ARCHIVE + payload + ";", encoding="utf-8")
    temporary.replace(path)
