"""ETF 数据采集基类 — 份额 + 收盘价 + 生成 data_xxx.js

口径（与 telexsemi.cn 一致）：
  当日净申购 = (当日份额 − 上一交易日份额) × 当日收盘价
  规模       = 份额 × 当日收盘价（亿元）

数据源：
  上交所份额：akshare.fund_etf_scale_sse(date='YYYYMMDD')
  深交所份额：akshare.fund_etf_scale_szse(date='YYYYMMDD')（或直接调用深交接口）
  收盘价   ：efinance.stock.get_quote_history(symbol, ktype=101, ...)

注意：
  - 上交所接口需要逐日期调用，深交所同理。先拿最近交易日全量一次，再回溯补历史。
  - efinance 不复权日线口径与原站一致。
"""
from __future__ import annotations
import json, re, time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"

# --------------------------- 交易日 & 日期 ---------------------------
def trade_dates(start: str, end: str) -> List[str]:
    """返回 start..end 之间的 A 股交易日（YYYY-MM-DD）"""
    import akshare as ak
    df = ak.tool_trade_date_hist_sina()
    df = df[(df["trade_date"] >= start) & (df["trade_date"] <= end)]
    return [d.strftime("%Y-%m-%d") if isinstance(d, datetime) else str(d)[:10] for d in df["trade_date"]]


def _ymd(d: str) -> str:
    return d.replace("-", "")


# --------------------------- 份额采集 ---------------------------
def fetch_share_sse(code: str, start: str, end: str, sleep: float = 0.3) -> Dict[str, float]:
    """上交所单只 ETF 的每日份额（亿份）。
    akshare.fund_etf_scale_sse 单日一次全量返回，我们逐日扫范围。"""
    import akshare as ak
    out: Dict[str, float] = {}
    for d in trade_dates(start, end):
        try:
            df = ak.fund_etf_scale_sse(date=_ymd(d))
        except Exception as e:
            print(f"  [SSE] {code} {d} 拉取失败: {e}")
            time.sleep(sleep * 3)
            continue
        if df is None or df.empty:
            continue
        # 列名随 akshare 版本略有变化，用模糊匹配
        code_col = next((c for c in df.columns if "代码" in c), None)
        share_col = next((c for c in df.columns if "份额" in c or "规模" in c), None)
        if not code_col or not share_col:
            continue
        row = df[df[code_col].astype(str).str.contains(code, na=False)]
        if row.empty:
            continue
        # 份额单位通常是份，转亿份
        v = float(row.iloc[0][share_col])
        out[d] = v / 1e8 if v > 1e6 else v  # 亿份
        time.sleep(sleep)
    return out


def fetch_share_szse(code: str, start: str, end: str, sleep: float = 0.3) -> Dict[str, float]:
    """深交所单只 ETF 的每日份额（亿份）。"""
    import akshare as ak
    out: Dict[str, float] = {}
    for d in trade_dates(start, end):
        try:
            df = ak.fund_etf_scale_szse(date=_ymd(d))
        except Exception as e:
            print(f"  [SZSE] {code} {d} 拉取失败: {e}")
            time.sleep(sleep * 3)
            continue
        if df is None or df.empty:
            continue
        code_col = next((c for c in df.columns if "代码" in c or "fund" in c.lower()), None)
        share_col = next((c for c in df.columns if "份额" in c or "规模" in c), None)
        if not code_col or not share_col:
            continue
        row = df[df[code_col].astype(str).str.contains(code, na=False)]
        if row.empty:
            continue
        v = float(row.iloc[0][share_col])
        out[d] = v / 1e8 if v > 1e6 else v
        time.sleep(sleep)
    return out


# --------------------------- 收盘价 ---------------------------
def fetch_close(symbol: str, start: str, end: str) -> Dict[str, float]:
    """不复权收盘价（东方财富 efinance 日线）。
    symbol: 如 510300 或 sz159915"""
    import efinance as ef
    # efinance: 上交所 510xxx 直接用 510300，深交所加 sz 前缀
    s = symbol if symbol.startswith("sz") else symbol
    try:
        df = ef.stock.get_quote_history(s, beg=start.replace("-", ""), end=end.replace("-", ""), ktype=101)
    except Exception as e:
        print(f"  [price] {symbol} 拉取失败: {e}")
        return {}
    if df is None or df.empty:
        return {}
    # efinance 返回列：日期,开盘,收盘,最高,最低,成交量,成交额,振幅,涨跌幅,涨跌额,换手率
    date_col = df.columns[0]
    close_col = next((c for c in df.columns if "收盘" in c or "close" in c.lower()), df.columns[2])
    out: Dict[str, float] = {}
    for _, r in df.iterrows():
        d = str(r[date_col])[:10]
        out[d] = float(r[close_col])
    return out


# --------------------------- 合并 & 计算 ---------------------------
def build_series(
    codes: List[str],
    names: Dict[str, str],
    colors: Dict[str, str],
    start: str,
    end: str,
    exchange_map: Dict[str, str],  # code -> "SSE" or "SZSE"
    nav_map: Optional[Dict[str, Dict[str, float]]] = None,  # code -> {date: nav}  纳指溢价率用
) -> Tuple[List[Dict], Dict, Dict]:
    """核心：拉份额+价格，按 code 构建 series，返回 (series_dict, funds_dict, totalFund)"""
    codes = list(codes)
    dates = trade_dates(start, end)
    print(f"交易日 {len(dates)} 个，{dates[0]} ~ {dates[-1]}")

    series: Dict[str, List[Dict]] = {}
    funds: Dict[str, Dict] = {}

    for code in codes:
        print(f"→ {code} {names[code]}")
        exch = exchange_map.get(code, "SSE")
        # 份额
        if exch == "SZSE":
            shares = fetch_share_szse(code, start, end)
        else:
            shares = fetch_share_sse(code, start, end)
        # 收盘价
        sym = f"sz{code}" if exch == "SZSE" else code
        closes = fetch_close(sym, start, end)

        rows = []
        prev_share: Optional[float] = None
        for d in dates:
            s = shares.get(d)
            c = closes.get(d)
            chg = None if s is None or prev_share is None else round(s - prev_share, 4)
            flow = None
            if chg is not None and c is not None:
                flow = round(chg * c, 4)  # 亿元
            pct = None
            # 用沪深300 510300 的 pct 作为大跌日标记（isBig 由官方页用 510300.pct）
            rows.append({
                "date": d,
                "share": None if s is None else round(s, 4),
                "chg": chg,
                "flow": flow,
                "close": None if c is None else round(c, 4),
                "pct": pct,
            })
            if s is not None:
                prev_share = s
        series[code] = rows

        # 基金汇总
        latest = [r for r in rows if r["share"] is not None]
        if latest:
            last = latest[-1]
            prev = latest[-2] if len(latest) >= 2 else None
            scale = round(last["share"] * last["close"], 2) if last["share"] and last["close"] else None
            premium = None
            nav_date = None
            if nav_map and code in nav_map:
                navs = nav_map[code]
                # 找最近一个 <= latest_date 的净值
                for nd in sorted(navs.keys(), reverse=True):
                    if nd <= last["date"]:
                        nav_date = nd
                        nav_val = navs[nd]
                        if nav_val and last["close"]:
                            premium = round((last["close"] / nav_val - 1) * 100, 2)
                        break
            funds[code] = {
                "code": code,
                "name": names[code],
                "color": colors[code],
                "exchange": exch,
                "url": "",
                "latest": last["share"],
                "latestDate": last["date"],
                "chg": last["chg"],
                "flow": last["flow"],
                "scale": scale,
                "premium": premium,
                "navDate": nav_date,
                "pctChange": None,
                "count": len(latest),
            }

    # TOTAL（所有代码相加）
    total_rows: Dict[str, Dict] = {}
    for code in codes:
        for r in series[code]:
            d = r["date"]
            tr = total_rows.setdefault(d, {"date": d, "share": 0.0, "chg": 0.0, "flow": 0.0, "close": None, "pct": None})
            if r["share"] is not None: tr["share"] = round(tr["share"] + r["share"], 4)
            if r["flow"] is not None: tr["flow"] = (tr["flow"] or 0) + r["flow"]
    TOTAL = sorted(total_rows.values(), key=lambda x: x["date"])
    series["TOTAL"] = [{**r, "flow": round(r["flow"], 4) if r["flow"] is not None else None} for r in TOTAL]

    if TOTAL:
        last = TOTAL[-1]
        funds["TOTAL"] = {
            "code": "TOTAL", "name": "合计", "color": "#333333", "exchange": "", "url": "",
            "latest": last["share"], "latestDate": last["date"],
            "chg": None, "flow": round(last["flow"], 4) if last["flow"] else None,
            "scale": None, "premium": None, "navDate": None, "pctChange": None,
            "count": len(TOTAL),
        }

    return series, funds, funds.get("TOTAL", {})


def build_config(
    *,
    codes: List[str],
    group: str,
    groupTitle: str,
    start: str,
    series: Dict,
    funds: Dict,
    totalFund: Dict,
    extra_config: Optional[Dict] = None,
) -> Dict:
    latest_date = None
    for code in codes:
        rows = series.get(code, [])
        valid = [r for r in rows if r["share"] is not None]
        if valid:
            latest_date = latest_date or valid[-1]["date"]
    first_code = codes[0]
    trading_days = len([r for r in series.get(first_code, []) if r["share"] is not None])

    cfg = {
        "config": {
            "codes": codes,
            "group": group,
            "groupTitle": groupTitle,
            "ratio": "",
            "latest": latest_date,
            "start": start,
            "tradingDays": trading_days,
            "shareSource": "上交所ETF规模 + 深交所基金规模日频（当日清算后）",
            "shareUrl": "https://www.sse.com.cn/market/funddata/volumn/etfvolumn/",
            "priceSource": "东方财富 · ETF历史行情（不复权收盘价）",
        },
        "funds": {k: v for k, v in funds.items() if k != "TOTAL"},
        "totalFund": totalFund,
        "series": series,
    }
    if extra_config:
        cfg["config"].update(extra_config)
    return cfg


def write_js(cfg: Dict, out_path: Path, var_name: str) -> None:
    js = f"window.{var_name} = {json.dumps(cfg, ensure_ascii=False, separators=(',', ':'))};"
    out_path.write_text(js, encoding="utf-8")
    print(f"✓ 写入 {out_path}  ({out_path.stat().st_size / 1024:.1f} KB)")
