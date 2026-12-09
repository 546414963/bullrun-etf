"""采集官军 10 只宽基 ETF 的每日份额 + 收盘价 → data_etf_official.js

运行：python run_official.py
依赖：pip install akshare pandas openpyxl

数据源（官方公开）：
  上交所份额: ak.fund_etf_scale_sse(date='YYYYMMDD') — 逐日全量
  深交所份额: ak.fund_scale_daily_szse(start,end,symbol='ETF') — 日频，限 ≤6 个月/片，分片拉
  收盘价:     ak.fund_etf_hist_em(symbol, period='daily', adjust='') — 不复权

口径：当日净申购 = (当日份额(亿份) − 上一交易日份额) × 当日收盘价
"""
from __future__ import annotations
import json, time
from datetime import date, timedelta, datetime
from pathlib import Path

import pandas as pd
import akshare as ak

ROOT = Path(__file__).resolve().parent  # etf-cycwatch 目录
WEB = ROOT / "web"
OUT = WEB / "data_etf_official.js"

# ========== 篮子 ==========
OFFICIAL_CODES = [
    # SSE
    ("510050", "上证50ETF华夏",          "#c0392b", "SSE"),
    ("510300", "沪深300ETF华泰柏瑞",     "#d04536", "SSE"),
    ("510310", "沪深300ETF易方达",       "#e87f2c", "SSE"),
    ("510330", "沪深300ETF华夏",         "#f59042", "SSE"),
    ("512100", "中证1000ETF南方",        "#9b59b6", "SSE"),
    ("588000", "科创50ETF华夏",           "#27ae60", "SSE"),
    ("588080", "科创板50ETF易方达",      "#16a085", "SSE"),
    ("510500", "中证500ETF南方",         "#8e44ad", "SSE"),
    # SZSE
    ("159919", "沪深300ETF嘉实",         "#e67e22", "SZSE"),
    ("159915", "创业板ETF易方达",         "#3498db", "SZSE"),
]

INDEX_GROUPS = [
    {"name": "上证50",   "codes": ["510050"]},
    {"name": "沪深300",  "codes": ["510300", "510310", "510330", "159919"]},
    {"name": "中证500",  "codes": ["510500"]},
    {"name": "中证1000", "codes": ["512100"]},
    {"name": "创业板",   "codes": ["159915"]},
    {"name": "科创50",   "codes": ["588000", "588080"]},
]

START = "2023-01-03"


# ========== 交易日 ==========
def trade_dates(start: str, end: str) -> list[str]:
    import datetime as dt
    s = dt.date.fromisoformat(start); e = dt.date.fromisoformat(end)
    df = ak.calendar_trade_date_hist_sina()
    df = df[(df["trade_date"] >= s) & (df["trade_date"] <= e)]
    return [str(d)[:10] for d in df["trade_date"]]


def _ymd(d: str) -> str: return d.replace("-", "")


# ========== SSE 份额（逐日全量） ==========
def fetch_all_sse_shares(dates: list[str]) -> dict[str, dict[str, float]]:
    print(f"[SSE] 逐日拉取 {len(dates)} 个交易日上交所 ETF 份额 ...")
    out: dict[str, dict[str, float]] = {}
    for i, d in enumerate(dates):
        try:
            df = ak.fund_etf_scale_sse(date=_ymd(d))
        except Exception as e:
            print(f"  [SSE] {d} ERR: {e}"); time.sleep(0.3); continue
        if df is None or df.empty: continue
        cm = next((c for c in df.columns if "代码" in c), None)
        sm = next((c for c in df.columns if "份额" in c), None)
        if not cm or not sm: continue
        m = {}
        for _, r in df.iterrows():
            try: m[str(r[cm]).strip()] = float(r[sm])
            except: continue
        out[d] = m
        if (i + 1) % 50 == 0 or i == len(dates) - 1:
            print(f"  {i+1}/{len(dates)}")
        time.sleep(0.12)
    return out


# ========== SZSE 份额（分片 ≤6 个月） ==========
def fetch_all_szse_shares(start: str, end: str) -> pd.DataFrame:
    print(f"[SZSE] 分片拉取 {start}~{end} 深交所 ETF 规模（限每片 ≤6 个月）...")
    s = datetime.strptime(start, "%Y-%m-%d")
    e = datetime.strptime(end, "%Y-%m-%d")
    cur, chunks = s, []
    while cur < e:
        nex = min(cur + timedelta(days=170), e)
        chunks.append((cur.strftime("%Y%m%d"), nex.strftime("%Y%m%d")))
        cur = nex + timedelta(days=1)

    all_df = []
    for i, (a, b) in enumerate(chunks):
        try:
            df = ak.fund_scale_daily_szse(start_date=a, end_date=b, symbol="ETF")
        except Exception as ex:
            print(f"  [{i+1}/{len(chunks)}] {a}~{b} ERR: {ex}"); time.sleep(1); continue
        if df is not None and not df.empty:
            all_df.append(df)
            print(f"  [{i+1}/{len(chunks)}] {a}~{b} → {len(df)} 行")
        else:
            print(f"  [{i+1}/{len(chunks)}] {a}~{b} → 空")
        time.sleep(0.4)

    if not all_df: return pd.DataFrame()
    out = pd.concat(all_df, ignore_index=True)
    out = out.drop_duplicates(subset=["日期", "基金代码"], keep="last")
    out = out.sort_values(["基金代码", "日期"]).reset_index(drop=True)
    print(f"[SZSE] 合计 {len(out)} 行")
    return out


# ========== 收盘价 ==========
def fetch_close(symbol: str, start: str, end: str) -> dict[str, float]:
    """不复权收盘价，EM 优先，EM 限流则降级到新浪源"""
    # 1) 东方财富
    try:
        df = ak.fund_etf_hist_em(symbol=symbol, period="daily",
                                 start_date=start.replace("-",""), end_date=end.replace("-",""), adjust="")
        if df is not None and not df.empty:
            dc, cc = df.columns[0], "收盘"
            return {str(r[dc])[:10]: float(r[cc]) for _, r in df.iterrows() if cc in df.columns}
    except Exception as e:
        print(f"  [price] {symbol} EM 失败，降级新浪源: {str(e)[:60]}")

    # 2) 新浪源（上交所 shXXXXXX / 深交所 szXXXXXX）
    try:
        sina_sym = symbol if symbol.startswith(("sh", "sz")) else \
                   ("sh" + symbol if symbol.startswith("5") else "sz" + symbol)
        df = ak.fund_etf_hist_sina(symbol=sina_sym)
        if df is not None and not df.empty:
            out = {}
            for _, r in df.iterrows():
                d = str(r["date"])[:10]
                if d < start or d > end: continue
                try: out[d] = float(r["close"])
                except: continue
            if out:
                print(f"  [price] {symbol} 新浪源 {len(out)} 行 ✓")
                return out
    except Exception as e:
        print(f"  [price] {symbol} 新浪也失败: {str(e)[:60]}")

    print(f"  [price] {symbol} 价格全空（限流），等 5 分钟后重跑补价")
    return {}


# ========== 主 ==========
def main():
    codes = [c[0] for c in OFFICIAL_CODES]
    name_map  = {c[0]: c[1] for c in OFFICIAL_CODES}
    color_map = {c[0]: c[2] for c in OFFICIAL_CODES}
    exch_map  = {c[0]: c[3] for c in OFFICIAL_CODES}

    end = date.today().isoformat()
    dates = trade_dates(START, end)
    print(f"=== 官军 10 只 ETF 采集 ===")
    print(f"交易日 {len(dates)} 个: {dates[0]} ~ {dates[-1]}")

    # 并行的份额拉取
    t0 = time.time()
    sse_all = fetch_all_sse_shares(dates)
    szse_df = fetch_all_szse_shares(START, end)
    print(f"份额拉取总耗时 {time.time()-t0:.1f}s")

    # SZSE 转 dict: {date: {code: 份}}
    szse_all: dict[str, dict[str, float]] = {}
    if not szse_df.empty:
        for _, r in szse_df.iterrows():
            d = str(r["日期"])[:10]
            szse_all.setdefault(d, {})[str(r["基金代码"]).strip()] = float(r["基金份额"])

    # 逐 code 构建
    series: dict[str, list[dict]] = {}
    funds: dict[str, dict] = {}
    latest_date = None

    for code in codes:
        exch = exch_map[code]; name = name_map[code]
        print(f"\n→ {code} {name} ({exch})")

        # 份额
        shares_by_date: dict[str, float] = {}
        if exch == "SSE":
            for d, m in sse_all.items():
                if code in m: shares_by_date[d] = m[code] / 1e8
        else:
            for d, m in szse_all.items():
                if d >= START and code in m: shares_by_date[d] = m[code] / 1e8

        closes = fetch_close(code, START, end); time.sleep(0.4)

        rows = []; prev = None
        for d in dates:
            sh = shares_by_date.get(d); cl = closes.get(d)
            chg = None if sh is None or prev is None else round(sh - prev, 4)
            flow = None
            if chg is not None and cl is not None: flow = round(chg * cl, 4)
            rows.append({"date": d,
                        "share": round(sh, 4) if sh is not None else None,
                        "chg": chg, "flow": flow,
                        "close": round(cl, 4) if cl is not None else None, "pct": None})
            if sh is not None: prev = sh

        series[code] = rows
        valid = [r for r in rows if r["share"] is not None]
        latest_date = latest_date or (valid[-1]["date"] if valid else None)
        last = valid[-1] if valid else {}

        funds[code] = {
            "code": code, "name": name, "color": color_map[code],
            "exchange": exch, "url": "",
            "latest": last.get("share"), "latestDate": last.get("date"),
            "chg": last.get("chg"), "flow": last.get("flow"),
            "scale": round(last.get("share",0)*last.get("close",0), 2) if last.get("share") and last.get("close") else None,
            "premium": None, "navDate": None, "pctChange": None,
            "count": len(valid),
        }
        print(f"    有效 {len(valid)} 日，最新 {last.get('date')} 份额 {last.get('share')}")

    # TOTAL
    total_map: dict[str, dict] = {}
    for code in codes:
        for r in series[code]:
            d = r["date"]
            tr = total_map.setdefault(d, {"date":d,"share":0.0,"chg":None,"flow":0.0,"close":None,"pct":None})
            if r["share"] is not None: tr["share"] = round(tr["share"] + r["share"], 4)
            if r["flow"] is not None: tr["flow"] = round(tr["flow"] + r["flow"], 4)
    total_rows = [total_map[d] for d in dates if d in total_map]
    series["TOTAL"] = total_rows
    if total_rows:
        last = total_rows[-1]
        funds["TOTAL"] = {
            "code":"TOTAL","name":"合计","color":"#333333","exchange":"","url":"",
            "latest":last["share"],"latestDate":last["date"],"chg":None,"flow":last["flow"],
            "scale":None,"premium":None,"navDate":None,"pctChange":None,"count":len(total_rows),
        }

    cfg = {
        "config": {
            "codes": codes, "indexGroups": INDEX_GROUPS,
            "group": "official", "groupTitle": "官军资金监控 · 10只宽基ETF",
            "ratio": "", "latest": latest_date or dates[-1], "start": START,
            "tradingDays": len([r for r in series[codes[0]] if r.get("share") is not None]),
            "shareSource": "上交所 ETF 规模日频 + 深交所基金规模日频（当日清算后）",
            "shareUrl": "https://www.sse.com.cn/market/funddata/volumn/etfvolumn/",
            "priceSource": "东方财富 · ETF 历史行情（不复权收盘价）",
        },
        "funds": {k:v for k,v in funds.items() if k!="TOTAL"},
        "totalFund": funds.get("TOTAL",{}),
        "series": series,
    }
    js = f"window.ETF_OFFICIAL_CONFIG = {json.dumps(cfg, ensure_ascii=False, separators=(',', ':'))};"
    OUT.write_text(js, encoding="utf-8")
    print(f"\n✓ 写入 {OUT}  ({OUT.stat().st_size/1024:.1f} KB)")


if __name__ == "__main__":
    main()
