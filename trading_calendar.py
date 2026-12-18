"""交易所日历。采集时联网更新，发布和页面读取只用存档。"""
import calendar
import html
import json
import re
from datetime import date, timedelta
from functools import lru_cache

NYSE = "https://www.nyse.com/trade/hours-calendars"
SZSE = "https://www.szse.cn/api/report/exchange/onepersistenthour/monthList?month="
SPECIAL_CLOSURES = {"2018-12-05", "2025-01-09"}  # 美国全国哀悼日


def download(url):
    # 静态发布的 Python 环境无第三方包，不在模块加载时导入。
    import requests
    response = requests.get(url, timeout=(4, 8))
    response.raise_for_status()
    return response.content.decode("utf-8-sig")


def weekdays(start, end):
    day, last = date.fromisoformat(start), date.fromisoformat(end)
    while day <= last:
        if day.weekday() < 5:
            yield day.isoformat()
        day += timedelta(days=1)


def china_sessions(start, end, sina, get=download):
    """沪深共用交易日。历史使用新浪全量交易日历，当月优先采用深交所逐日交易标志。"""
    month = end[:7]
    first = month + "-01"
    last = f"{month}-{calendar.monthrange(int(end[:4]), int(end[5:7]))[1]}"
    sessions = {day for day in sina if start <= day <= end and date.fromisoformat(day).weekday() < 5}
    if start < first and (not sessions or min(sessions) != start):
        raise ValueError("沪深历史交易日历缺少起始交易日")
    try:
        rows = json.loads(get(SZSE + month))["data"]
        flags = {r["jyrq"]: str(r["jybz"]) for r in rows}
        if (len(flags) != int(last[-2:]) or set(flags.values()) != {"0", "1"}
                or any(f"{month}-{n:02d}" not in flags for n in range(1, len(flags) + 1))):
            raise ValueError("深交所月历不完整")
        current = {d for d in weekdays(first, last) if flags[d] == "1"}
        if len(current) < 10:
            raise ValueError("深交所月历交易日异常")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        # 历史日历尚未更新到目标月份时，不能把旧数据误判为休市。
        if not any(first <= d <= last for d in sina):
            raise ValueError("沪深交易日历尚未覆盖目标月份") from exc
        print(f"深交所月历不可用，采用新浪交易日历 ({type(exc).__name__})")
    else:
        sessions = {d for d in sessions if d < first} | {d for d in current if start <= d <= end}
    return sorted(sessions)


def nyse_holidays(page):
    """只读 NYSE 全日休市表。提前收盘在脚注中，仍算一个交易日。"""
    tables = re.findall(r"<table\b.*?</table>", page, re.I | re.S)
    table = next((t for t in tables if "Thanksgiving" in t and "Good Friday" in t), "")
    table = re.sub(r"<sup\b.*?</sup>", "", table, flags=re.I | re.S)
    rows = [[html.unescape(re.sub("<[^>]+>", "", cell)).strip()
             for cell in re.findall(r"<t[hd]\b[^>]*>(.*?)</t[hd]>", row, re.I | re.S)]
            for row in re.findall(r"<tr\b.*?</tr>", table, re.I | re.S)]
    if not rows or len(rows) < 11 or len(rows[0]) < 2 or any(len(r) != len(rows[0]) for r in rows):
        raise ValueError("NYSE holiday table incomplete")
    result = {}
    months = "January February March April May June July August September October November December".split()
    for column, year in enumerate(rows[0][1:], 1):
        closed = set()
        for row in rows[1:]:
            value = row[column]
            if value in ("—", "-", "–"):
                continue
            m = re.search(r"(\w+)\s+(\d{1,2})\b", value)
            if not m:
                raise ValueError("Invalid NYSE date")
            day = date(int(year), months.index(m[1])+1, int(m[2]))
            if day.weekday() >= 5:
                raise ValueError("Unexpected NYSE weekend")
            closed.add(day.isoformat())
        if len(closed) < 9:
            raise ValueError("Incomplete NYSE year")
        result[year] = sorted(closed)
    return result


def refresh_nyse(previous, today, get=download):
    previous = previous or {}
    if previous.get("checked") == today:
        return previous
    try:
        years = nyse_holidays(get(NYSE))
        if today[:4] not in years:
            raise ValueError("NYSE calendar out of date")
    except (OSError, ValueError, TypeError) as exc:
        print(f"NYSE 日历暂不可用，沿用上次日历和交易所规则 ({type(exc).__name__})")
        return previous
    return {"checked": today, "years": {**previous.get("years", {}), **years}}


@lru_cache(maxsize=32)
def regular_closures(year):
    """美股历史和离线兜底规则，覆盖本站 2016 年以来的行情。"""
    def nth(month, weekday, n):
        first = date(year, month, 1)
        return first + timedelta(days=(weekday-first.weekday()) % 7 + 7*(n-1))

    def observed(month, day):
        d = date(year, month, day)
        return d + timedelta(days={5: -1, 6: 1}.get(d.weekday(), 0))

    # 公历复活节（Meeus/Jones/Butcher），往前两天是耶稣受难日。
    a, (b, c) = year % 19, divmod(year, 100)
    h = (19*a + b - b//4 - (b-(b+8)//25+1)//3 + 15) % 30
    l = (32 + 2*(b%4) + 2*(c//4) - h - c%4) % 7
    month, offset = divmod(h+l-7*((a+11*h+22*l)//451)+114, 31)
    good_friday = date(year, month, offset+1) - timedelta(days=2)
    # 元旦为星期六时 NYSE 不在上一年最后一个星期五补休。
    days = {nth(1,0,3), nth(2,0,3), good_friday, nth(6,0,1)-timedelta(days=7),
            observed(7,4), nth(9,0,1), nth(11,3,4), observed(12,25)}
    if date(year,1,1).weekday() != 5:
        days.add(observed(1,1))
    if year >= 2022:
        days.add(observed(6,19))
    return {d.isoformat() for d in days}


def us_sessions(start, end, nyse=None):
    years = (nyse or {}).get("years", {})
    closed = SPECIAL_CLOSURES.copy()
    for year in range(int(start[:4]), int(end[:4])+1):
        closed.update(years.get(str(year)) or regular_closures(year))
    return [d for d in weekdays(start, end) if d not in closed]
