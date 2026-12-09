"""快速验证：用 SZSE CSV 份额 + 新浪价格，10 秒生成完整 data

前提：SZSE CSV 已存在（_probe_szse2.py 已跑过）
      SSE 份额从原站 .js 里恢复（已经验证和自采集一致）
"""
import json, re, sys
from pathlib import Path
from datetime import date
import pandas as pd
import akshare as ak

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
START = "2023-01-03"

def trade_dates(s, e):
    import datetime as dt
    df = ak.calendar_trade_date_hist_sina()
    s_d = dt.date.fromisoformat(s); e_d = dt.date.fromisoformat(e)
    df = df[(df["trade_date"] >= s_d) & (df["trade_date"] <= e_d)]
    return [str(d)[:10] for d in df["trade_date"]]

def fetch_close_sina(code, start, end):
    """新浪源收盘价"""
    sina = ("sh" + code) if code.startswith("5") else ("sz" + code)
    try:
        df = ak.fund_etf_hist_sina(symbol=sina)
    except Exception as e:
        print(f"  [price] {code} ERR {e}"); return {}
    out = {}
    for _, r in df.iterrows():
        d = str(r["date"])[:10]
        if start <= d <= end:
            try: out[d] = float(r["close"])
            except: continue
    return out

def fetch_nav_pcf(code):
    """通过 fund_etf_pcf 拉每日净值（申赎单位净值 / 申赎单位）
    注意：PCF 只返回最近一次清单，需要和收盘价配合做溢价率近似
    """
    try:
        df = ak.fund_etf_pcf(symbol=code)
    except Exception as e:
        print(f"  [nav] {code} ERR {e}"); return None
    if df is None or df.empty: return None
    unit = df["申赎单位"].iloc[0] or 1
    nav_unit = df["申赎单位净值"].iloc[0]
    if unit and nav_unit: return round(nav_unit / unit, 5)
    return None

def fetch_nav_history_em(code, start=START):
    """天天基金 open_fund_info_em 拉逐日单位净值（QDII 可能滞后）"""
    try:
        df = ak.fund_open_fund_info_em(symbol=code, indicator="单位净值走势")
    except Exception as e:
        print(f"  [nav_hist] {code} ERR {e}"); return {}
    if df is None or df.empty: return {}
    out = {}
    for _, r in df.iterrows():
        d = str(r["净值日期"])[:10]
        if d >= start:
            try: out[d] = float(r["单位净值"])
            except: continue
    return out

def main():
    target = sys.argv[1] if len(sys.argv) > 1 else "official"

    if target == "official":
        CODES_CFG = [
            ("510050", "上证50ETF华夏", "#c0392b", "SSE"),
            ("510300", "沪深300ETF华泰柏瑞", "#d04536", "SSE"),
            ("510310", "沪深300ETF易方达", "#e87f2c", "SSE"),
            ("510330", "沪深300ETF华夏", "#f59042", "SSE"),
            ("512100", "中证1000ETF南方", "#9b59b6", "SSE"),
            ("588000", "科创50ETF华夏", "#27ae60", "SSE"),
            ("588080", "科创板50ETF易方达", "#16a085", "SSE"),
            ("510500", "中证500ETF南方", "#8e44ad", "SSE"),
            ("159919", "沪深300ETF嘉实", "#e67e22", "SZSE"),
            ("159915", "创业板ETF易方达", "#3498db", "SZSE"),
        ]
        GROUPS = [
            {"name": "上证50",   "codes": ["510050"]},
            {"name": "沪深300",  "codes": ["510300","510310","510330","159919"]},
            {"name": "中证500",  "codes": ["510500"]},
            {"name": "中证1000", "codes": ["512100"]},
            {"name": "创业板",   "codes": ["159915"]},
            {"name": "科创50",   "codes": ["588000","588080"]},
        ]
        OUT = WEB / "data_etf_official.js"
        VAR = "ETF_OFFICIAL_CONFIG"
    else:
        CODES_CFG = [
            ("159941", "纳指ETF广发", "#3498db", "SZSE"),
            ("513100", "纳指ETF国泰", "#2980b9", "SSE"),
            ("159501", "纳指ETF嘉实", "#1abc9c", "SZSE"),
            ("513300", "纳斯达克ETF华夏", "#16a085", "SSE"),
            ("159632", "纳斯达克ETF华安", "#27ae60", "SZSE"),
        ]
        GROUPS = []
        OUT = WEB / "data_etf_nasdaq.js"
        VAR = "ETF_NASDAQ_CONFIG"

    codes = [c[0] for c in CODES_CFG]
    name_map  = {c[0]: c[1] for c in CODES_CFG}
    color_map = {c[0]: c[2] for c in CODES_CFG}
    exch_map  = {c[0]: c[3] for c in CODES_CFG}

    end = date.today().isoformat()
    dates = trade_dates(START, end)
    print(f"=== {target} 组装 === 交易日 {len(dates)}: {dates[0]} ~ {dates[-1]}")

    # SSE 份额：从当前 data_*.js 读（我们之前验证过和自采集一致）
    # SSE 份额：优先读自建 CSV 缓存，没有则从 data JS 恢复
    print("[份额] SSE 份额 ...")
    sse_shares = {}
    sse_csv = ROOT / "web" / "sse_shares_cache.csv"
    if sse_csv.exists():
        df_sse = pd.read_csv(sse_csv, dtype={"date": str, "code": str})
        for _, r in df_sse.iterrows():
            d = str(r["date"])[:10]
            if START <= d <= end:
                sse_shares.setdefault(d, {})[r["code"]] = float(r["share"]) / 1e8  # CSV 存原始份，转亿份
        print(f"  从 CSV 读 {len(df_sse)} 行")
    else:
        # 从当前 data JS 恢复（兜底）
        raw = OUT.read_text(encoding="utf-8")
        m = re.search(rf"window\.{VAR}\s*=\s*(\{{.*\}});", raw, re.DOTALL)
        if m:
            old = json.loads(m.group(1))
            for code in codes:
                if exch_map[code] != "SSE": continue
                for row in old.get("series", {}).get(code, []):
                    if row.get("share") is not None:
                        sse_shares.setdefault(row["date"], {})[code] = row["share"]
            print(f"  从 JS 兜底恢复 {sum(len(v) for v in sse_shares.values())} 行")
        else:
            print("  ⚠ 无 SSE 份额数据源！")

    # SZSE 份额：从 CSV 读
    print("[份额] 从 CSV 恢复 SZSE ...")
    szse_shares = {}
    szse_csv = ROOT / "_szse_shares_raw.csv"
    if szse_csv.exists():
        df = pd.read_csv(szse_csv, dtype={"日期": str, "基金代码": str})
        for _, r in df.iterrows():
            d = str(r["日期"])[:10]
            if START <= d <= end:
                szse_shares.setdefault(d, {})[r["基金代码"]] = float(r["基金份额"]) / 1e8
        print(f"  SZSE {sum(len(v) for v in szse_shares.values())} 行")
    else:
        print("  ⚠ SZSE CSV 不存在，从 old JS 恢复")
        if m:
            for code in codes:
                if exch_map[code] != "SZSE": continue
                for row in old.get("series", {}).get(code, []):
                    if row.get("share") is not None:
                        szse_shares.setdefault(row["date"], {})[code] = row["share"]

    # 新浪价格
    print("[价格] 新浪源 ...")
    closes = {}
    for code in codes:
        closes[code] = fetch_close_sina(code, START, end)
        print(f"  {code}: {len(closes[code])} 行")

    # 纳指页：先拉 PCF 最新净值，再拉逐日 NAV 历史算真溢价率
    nav_map = {}
    prem_map = {}  # prem_map[code] = {date: premium_pct}
    if target == "nasdaq":
        print("[净值] PCF 拉纳指 QDII 最新净值...")
        for code in codes:
            nav_map[code] = fetch_nav_pcf(code)
            print(f"  {code}: nav={nav_map[code]}")
        print("[净值] 天天基金拉逐日 NAV（算历史溢价率）...")
        for code in codes:
            nav_hist = fetch_nav_history_em(code, START)
            cl_map = closes[code]
            prem = {}
            for d in nav_hist:
                cl = cl_map.get(d); nav = nav_hist[d]
                if cl and nav and nav > 0:
                    prem[d] = round((cl / nav - 1) * 100, 2)
            prem_map[code] = prem
            print(f"  {code}: NAV {len(nav_hist)}行, 溢价率 {len(prem)}行")

    # 组装
    series = {}; funds = {}; latest_date = None
    for code in codes:
        exch = exch_map[code]
        shares_by_date = {}
        if exch == "SSE":
            for d, m in sse_shares.items():
                if code in m: shares_by_date[d] = m[code]
        else:
            for d, m in szse_shares.items():
                if d >= START and code in m: shares_by_date[d] = m[code]

        rows = []; prev = None
        for d in dates:
            sh = shares_by_date.get(d); cl = closes[code].get(d)
            chg = None if sh is None or prev is None else round(sh - prev, 4)
            flow = None
            if chg is not None and cl is not None: flow = round(chg * cl, 4)
            rows.append({"date": d,
                        "share": round(sh, 4) if sh is not None else None,
                        "chg": chg, "flow": flow,
                        "close": round(cl, 4) if cl is not None else None, "pct": None})
            if sh is not None: prev = sh

        series[code] = rows
        valid_share = [r for r in rows if r["share"] is not None]
        valid_close = [r for r in rows if r["close"] is not None]
        # latest_date 取价格最新日期（价格每天有，份额可能滞后 1-2 天）
        price_latest = valid_close[-1]["date"] if valid_close else None
        share_latest = valid_share[-1]["date"] if valid_share else None
        latest_date = latest_date or price_latest or share_latest
        # last/prev 保持用有份额的行（funds.latest 是份额数值）
        last = valid_share[-1] if valid_share else {}
        prev = valid_share[-2] if len(valid_share) >= 2 else {}
        # 溢价率 = 收盘价 / 净值 - 1（纳指 QDII 基金净值滞后 1 个交易日）
        premium = None; nav_date = None
        if code in nav_map and nav_map[code] is not None:
            nav = nav_map[code]
            cl = last.get("close") or closes[code].get(last.get("date", ""))
            if cl: premium = round((cl / nav - 1) * 100, 2)
            nav_date = last.get("date")
        funds[code] = {"code": code, "name": name_map[code], "color": color_map[code],
                       "exchange": exch, "url": "",
                       "latest": last.get("share"), "latestDate": last.get("date"),
                       "chg": last.get("chg"), "flow": last.get("flow"),
                       "prevShare": prev.get("share"),
                       "scale": round(last.get("share",0)*last.get("close",0),2) if last.get("share") and last.get("close") else None,
                       "prevScale": round(prev.get("share",0)*prev.get("close",0),2) if prev.get("share") and prev.get("close") else None,
                       "premium": premium, "navDate": nav_date,
                       "count": len(valid_share)}

    # TOTAL
    total_map = {}
    for code in codes:
        for r in series[code]:
            d = r["date"]
            tr = total_map.setdefault(d, {"date":d,"share":0.0,"chg":None,"flow":0.0,"close":None,"pct":None})
            if r["share"] is not None: tr["share"] = round(tr["share"]+r["share"], 4)
            if r["flow"] is not None: tr["flow"] = round(tr["flow"]+r["flow"], 4)
    total_rows = [total_map[d] for d in dates if d in total_map]
    series["TOTAL"] = total_rows
    # 找最后一个有效行（share > 0）
    valid_total = [r for r in total_rows if r.get("share", 0) > 0]
    if valid_total:
        last_t = valid_total[-1]
        prev_t = valid_total[-2] if len(valid_total) >= 2 else {}
        funds["TOTAL"] = {"code":"TOTAL","name":"合计","color":"#333333","exchange":"","url":"",
                          "latest":last_t["share"],"latestDate":last_t["date"],"chg":None,"flow":last_t["flow"],
                          "prevShare":prev_t.get("share"),
                          "scale":round(last_t["share"]*(last_t.get("close") or 0),2) if last_t.get("close") else None,
                          "prevScale":round(prev_t.get("share",0)*(prev_t.get("close") or 0),2) if prev_t.get("close") else None,
                          "premium":None,"navDate":None,"count":len(valid_total)}


    # ========== 月度聚合（每年 1 行 + 每月 1 行） ==========
    def calc_monthly_table(series, start_year=2023):
        """聚合年度/月度份额变化：月末份额 + 规模 + 净申购 + 净流入"""
        import calendar
        monthly = []
        codes_except_total = [c for c in codes]
        # 每年每月聚合
        years = sorted(set(r["date"][:4] for r in series["TOTAL"] if r.get("share",0) > 0))
        for y in years:
            valid_this_year = [r for r in series["TOTAL"] if r["date"].startswith(y) and r.get("share",0) > 0]
            if not valid_this_year: continue
            # 年小计：年度首末份额差 = 年份额变化
            year_start = valid_this_year[0]; year_end = valid_this_year[-1]
            year_flow = sum(r.get("flow",0) for r in valid_this_year if r.get("flow") is not None)
            year_flow_in = sum(max(0, r.get("flow",0)) for r in valid_this_year if r.get("flow") is not None)
            year_flow_out = sum(min(0, r.get("flow",0)) for r in valid_this_year if r.get("flow") is not None)
            monthly.append({"period": f"▸{y} 年", "days": len(valid_this_year),
                            "shareStart": round(year_start["share"],2), "shareEnd": round(year_end["share"],2),
                            "shareChg": round(year_end["share"]-year_start["share"],2),
                            "scaleEnd": round(year_end["share"]*(year_end.get("close") or 0),2) if year_end.get("close") else None,
                            "scaleChg": None,
                            "flow": round(year_flow,2),
                            "flowIn": round(year_flow_in,2), "flowOut": round(-year_flow_out,2),
                            "chgPct": round((year_end["share"]/year_start["share"]-1)*100,2) if year_start["share"] else None})
            # 每月
            for m in range(12, 0, -1):
                last_day = calendar.monthrange(int(y), m)[1]
                m_str = f"{y}-{m:02d}"
                valid_this_month = [r for r in valid_this_year if r["date"].startswith(m_str)]
                if not valid_this_month: continue
                ms = valid_this_month[0]; me = valid_this_month[-1]
                mf = sum(r.get("flow",0) for r in valid_this_month if r.get("flow") is not None)
                mfi = sum(max(0, r.get("flow",0)) for r in valid_this_month if r.get("flow") is not None)
                monthly.append({"period": f"{m} 月 ({len(valid_this_month)}个交易日)", "days": len(valid_this_month),
                                "shareStart": round(ms["share"],2), "shareEnd": round(me["share"],2),
                                "shareChg": round(me["share"]-ms["share"],2),
                                "scaleEnd": round(me["share"]*(me.get("close") or 0),2) if me.get("close") else None,
                                "flow": round(mf,2), "flowIn": round(mfi,2),
                                "chgPct": round((me["share"]/ms["share"]-1)*100,2) if ms["share"] else None})
        return monthly

    monthly_table = calc_monthly_table(series)

    # ========== banner 统计 ==========
    banner_stats = {}
    try:
        t = funds["TOTAL"]
        # latest_date 已在上面循环里算好（取价格的最新日期），不要覆盖
        latest_share = t.get("latest") or 0
        total_scale = t.get("scale") or 0
        # 规模占比（各 ETF scale 之和）
        fund_scales = [(c, (funds[c].get("scale") or 0)) for c in codes]
        fund_scales.sort(key=lambda x: -x[1])
        total_scale = sum(s for _, s in fund_scales)
        top3_scale = sum(s for _, s in fund_scales[:3])
        banner_stats["scaleTop3"] = round(top3_scale / total_scale * 100, 1) if total_scale else None
        # 近 1 月净流入
        valid_all = [r for r in series["TOTAL"] if r.get("share",0) > 0]
        last30 = valid_all[-22:] if len(valid_all) >= 22 else valid_all
        banner_stats["flowMonth"] = round(sum(r.get("flow",0) for r in last30 if r.get("flow") is not None), 2)
        # 近一年份额变化
        last_year = valid_all[-250:] if len(valid_all) >= 250 else valid_all
        if last_year:
            banner_stats["shareYrStart"] = round(last_year[0]["share"], 2)
            banner_stats["shareYrEnd"] = round(last_year[-1]["share"], 2)
            banner_stats["shareYrChg"] = round(last_year[-1]["share"] - last_year[0]["share"], 2)
        # 合计规模（所有 fund scale 之和，不是 TOTAL.scale，因为 TOTAL 没 close）
        banner_stats["totalScale"] = round(sum((funds[c].get("scale") or 0) for c in codes), 2)
        banner_stats["totalShare"] = round(latest_share, 2)
        banner_stats["codesTop"] = fund_scales[:3]
    except Exception as e:
        pass

    cfg = {"config": {"codes": codes,
                      "indexGroups": GROUPS,
                      "group": target,
                      "groupTitle": f"{'官军资金监控 · 10只宽基ETF' if target=='official' else '纳指 ETF'}",
                      "ratio": "", "latest": latest_date or dates[-1], "start": START,
                      "tradingDays": len([r for r in series[codes[0]] if r.get("share") is not None]),
                      "shareSource": "上交所ETF规模日频 + 深交所基金规模日频（当日清算后）",
                      "priceSource": "新浪财经 · ETF历史行情（不复权收盘价）"},
           "funds": {k:v for k,v in funds.items() if k!="TOTAL"},
           "totalFund": funds.get("TOTAL",{}),
           "banner": banner_stats,
           "monthlyTable": monthly_table,
           "series": series,
           "premMap": prem_map if target=="nasdaq" else {}}

    js = f"window.{VAR} = {json.dumps(cfg, ensure_ascii=False, separators=(',', ':'))};"
    OUT.write_text(js, encoding="utf-8")
    print(f"\n✓ 写入 {OUT} ({OUT.stat().st_size/1024:.1f} KB)")
    t = funds["TOTAL"]
    print(f"\nTOTAL: 份额 {t['latest']} 亿, 最新 {t['latestDate']}, 净申购 {t['flow']} 亿元")


if __name__ == "__main__": main()
