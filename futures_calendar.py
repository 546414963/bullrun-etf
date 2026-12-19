"""中金所股指期货交易日和挂牌月份。输入日期均为北京时间，不发起网络请求。

真实交易日仅返回本地已收录日历内的日期。跨出公告年份的远月合约仅估算
第三个周五，展示时须用 expiry_estimated 标记，不能据此判定未来是否开市。
"""
from datetime import date, timedelta
from functools import lru_cache
import re

from trading_calendar import weekdays


# 每年只记周一至周五的休市日期 MMDD，法定补班周末仍休市。
# 2010–2026 与本项目 AKShare 沪深历史日历交叉核对，含 2020 春节延长休市。
# 2022–2027 对照中金所年度休市通知，依次为中金所发〔2021〕64、〔2022〕81、
# 〔2023〕78、〔2024〕74、〔2025〕55、〔2026〕60 号。
# 2027 公告 https://www.cffex.com.cn/cn/jystz/20261218/48964.html
_CLOSED = {
    2010: "0101 0215 0216 0217 0218 0219 0405 0503 0614 0615 0616 0922 0923 0924 1001 1004 1005 1006 1007",
    2011: "0103 0202 0203 0204 0207 0208 0404 0405 0502 0606 0912 1003 1004 1005 1006 1007",
    2012: "0102 0103 0123 0124 0125 0126 0127 0402 0403 0404 0430 0501 0622 1001 1002 1003 1004 1005",
    2013: "0101 0102 0103 0211 0212 0213 0214 0215 0404 0405 0429 0430 0501 0610 0611 0612 0919 0920 1001 1002 1003 1004 1007",
    2014: "0101 0131 0203 0204 0205 0206 0407 0501 0502 0602 0908 1001 1002 1003 1006 1007",
    2015: "0101 0102 0218 0219 0220 0223 0224 0406 0501 0622 0903 0904 1001 1002 1005 1006 1007",
    2016: "0101 0208 0209 0210 0211 0212 0404 0502 0609 0610 0915 0916 1003 1004 1005 1006 1007",
    2017: "0102 0127 0130 0131 0201 0202 0403 0404 0501 0529 0530 1002 1003 1004 1005 1006",
    2018: "0101 0215 0216 0219 0220 0221 0405 0406 0430 0501 0618 0924 1001 1002 1003 1004 1005 1231",
    2019: "0101 0204 0205 0206 0207 0208 0405 0501 0502 0503 0607 0913 1001 1002 1003 1004 1007",
    2020: "0101 0124 0127 0128 0129 0130 0131 0406 0501 0504 0505 0625 0626 1001 1002 1005 1006 1007 1008",
    2021: "0101 0211 0212 0215 0216 0217 0405 0503 0504 0505 0614 0920 0921 1001 1004 1005 1006 1007",
    2022: "0103 0131 0201 0202 0203 0204 0404 0405 0502 0503 0504 0603 0912 1003 1004 1005 1006 1007",
    2023: "0102 0123 0124 0125 0126 0127 0405 0501 0502 0503 0622 0623 0929 1002 1003 1004 1005 1006",
    2024: "0101 0209 0212 0213 0214 0215 0216 0404 0405 0501 0502 0503 0610 0916 0917 1001 1002 1003 1004 1007",
    2025: "0101 0128 0129 0130 0131 0203 0204 0404 0501 0502 0505 0602 1001 1002 1003 1006 1007 1008",
    2026: "0101 0102 0216 0217 0218 0219 0220 0223 0406 0501 0504 0505 0619 0925 1001 1002 1005 1006 1007",
    2027: "0101 0205 0208 0209 0210 0211 0212 0405 0503 0504 0505 0609 0915 1001 1004 1005 1006 1007",
}
_HOLIDAYS = {date(y, int(md[:2]), int(md[2:])) for y, dates in _CLOSED.items() for md in dates.split()}
_FIRST = date(2010, 4, 16)  # IF 首日挂牌 1005、1006、1009、1012
CONFIRMED_THROUGH = f"{max(_CLOSED)}-12-31"
_ONE_DAY = timedelta(days=1)


def _date(day: str) -> date:
    d = date.fromisoformat(day)
    if d.isoformat() != day:
        raise ValueError("交易日期须为 YYYY-MM-DD")
    return d


def is_confirmed(day: str) -> bool:
    """交易日历是否覆盖该自然日，包括已知休市日期。"""
    d = _date(day)
    return d >= _FIRST and d.year in _CLOSED


def is_session(day: str) -> bool:
    """只判定已收录的交易日，日历未知时避免把休市当作漏采。"""
    d = _date(day)
    if d.year not in _CLOSED or d < _FIRST:
        raise ValueError(f"股指期货日历未覆盖 {day}")
    return d.weekday() < 5 and d not in _HOLIDAYS


def next_session(day: str) -> str:
    """严格晚于给定日期的第一个交易日。"""
    d = _date(day) + _ONE_DAY
    while not is_session(d.isoformat()):
        d += _ONE_DAY
    return d.isoformat()


@lru_cache(maxsize=256)
def expiry(suffix: str) -> str:
    """最后交易日为合约月第三个周五，遇休市顺延至首个交易日。"""
    if not isinstance(suffix, str) or not re.fullmatch(r"[0-9]{2}(?:0[1-9]|1[0-2])", suffix) or suffix < "1005":
        raise ValueError(f"无效股指期货月份 {suffix!r}，应为 YYMM")
    middle = date(2000 + int(suffix[:2]), int(suffix[2:]), 15)
    third_friday = middle + timedelta(days=(4 - middle.weekday()) % 7)
    day = third_friday.isoformat()
    if not is_confirmed(day) or is_session(day):
        return day
    return next_session(day)


def expiry_estimated(suffix: str) -> bool:
    """仅有规则推算到期日，尚无对应年份休市表。"""
    return not is_confirmed(expiry(suffix))


def contracts(day: str) -> list[str]:
    """返回最近交易日的当月、次月及随后两个季月，不按成交量提前切换。

    到期日仍交易旧合约，下一交易日起才挂牌新合约。产品各自上市前无行情，
    这里仅计算通用月份，不判断具体品种是否已挂牌。
    """
    d = _date(day)
    while not is_session(d.isoformat()):
        d -= _ONE_DAY
    # 月份序号从 1 开始，3、6、9、12 的绝对序号均为 3 的倍数。
    front = (d.year - 2000) * 12 + d.month
    if (d.year, d.month) == (_FIRST.year, _FIRST.month) or d.isoformat() > expiry(d.strftime("%y%m")):
        front += 1
    quarter = ((front + 1) // 3 + 1) * 3
    result = []
    for month in (front, front + 1, quarter, quarter + 3):
        yy, m = divmod(month - 1, 12)
        result.append(f"{yy:02d}{m+1:02d}")
    return result


def generate_calendar(start: str, end: str) -> dict:
    """闭区间交易日及其全部挂牌合约的到期日，包括区间外的远月。"""
    if not is_confirmed(start) or not is_confirmed(end) or start > end:
        raise ValueError(f"股指期货日期区间无效，已收录 {_FIRST} 至 {CONFIRMED_THROUGH}")
    days = [d for d in weekdays(start, end) if is_session(d)]
    months = sorted({suffix for d in days for suffix in contracts(d)})
    return {"days": days, "expiries": {s: expiry(s) for s in months}}
