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

    # ============================================================
    # 份额拉取（akshare 新接口，全实时、全历史）
    # fund_etf_scale_sse(date=YYYYMMDD)        → SSE 每日份额，支持历史
    # fund_scale_daily_szse(start,end,symbol)  → SZSE 每日份额，支持历史区间（单次≤6个月）
    # 注：fund_etf_scale_szse() 只是"当日快照"，且快照对应的是上一交易日，
    #     早期版本直接写到最新交易日，会造成日期错位并让缺口日合计份额偏小，已弃用。
    # ============================================================
    print("[份额] SSE 份额（akshare fund_etf_scale_sse）...")
    sse_shares = {}  # {date: {code: 亿份}}
    import time as _t

    # 先从旧 JS 恢复历史份额（兜底用，避免全量重拉太慢）
    raw = OUT.read_text(encoding="utf-8")
    m_old = re.search(rf"window\.{VAR}\s*=\s*(\{{.*\}});", raw, re.DOTALL)
    old_cfg = json.loads(m_old.group(1)) if m_old else None
    if old_cfg:
        for code in codes:
            if exch_map[code] != "SSE": continue
            for row in old_cfg.get("series", {}).get(code, []):
                if row.get("share") is not None:
                    sse_shares.setdefault(row["date"], {})[code] = row["share"]
        print(f"  从旧 JS 恢复 SSE {sum(len(v) for v in sse_shares.values())} 行")

    # 从最近 7 个交易日开始，逐日用新接口更新（只补缺口，不覆盖已有）
    sse_codes = [c for c in codes if exch_map[c] == "SSE"]
    recent_dates = dates[-14:]  # 最近 14 个交易日
    for d in recent_dates:
        d_str = d.replace("-", "")
        try:
            df_sse = ak.fund_etf_scale_sse(date=d_str)
            if df_sse is None or df_sse.empty: continue
            for _, r in df_sse.iterrows():
                code = str(r["基金代码"]).zfill(6)
                if code not in sse_codes: continue
                existing = sse_shares.get(d, {}).get(code)
                if existing is None:  # 只补缺口
                    sse_shares.setdefault(d, {})[code] = float(r["基金份额"]) / 1e8
            print(f"  {d}: SSE 拉取 {len(df_sse)} 只 ETF")
        except Exception as e:
            print(f"  {d}: SSE ERR {e}")
        _t.sleep(0.5)

    total_sse = sum(len(v) for v in sse_shares.values())
    print(f"  SSE 总计 {total_sse} 行（历史+新增）")

    # SZSE：日频接口带日期区间，可回补历史（单次查询跨度不超过 6 个月）
    print("[份额] SZSE 份额（akshare fund_scale_daily_szse）...")
    szse_shares = {}
    szse_codes = [c for c in codes if exch_map[c] == "SZSE"]

    # 先从旧 JS 恢复历史（兜底）
    if old_cfg:
        for code in szse_codes:
            for row in old_cfg.get("series", {}).get(code, []):
                if row.get("share") is not None:
                    szse_shares.setdefault(row["date"], {})[code] = row["share"]
        print(f"  从旧 JS 恢复 SZSE {sum(len(v) for v in szse_shares.values())} 行")

    def _szse_pull(start_d, end_d):
        """拉取 [start_d, end_d] 区间的深市日频份额，返回更新行数。区间跨度需 ≤6 个月。"""
        n = 0
        try:
            df = ak.fund_scale_daily_szse(start_date=start_d.replace("-", ""),
                                          end_date=end_d.replace("-", ""), symbol="ETF")
        except Exception as e:
            print(f"  SZSE {start_d}~{end_d} ERR {e}")
            return 0
        if df is None or df.empty:
            return 0
        for _, r in df.iterrows():
            code = str(r["基金代码"]).zfill(6)
            if code not in szse_codes: continue
            d = str(r["日期"])[:10]
            if d < START: continue
            # 日频接口是官方历史，直接覆盖（可修正早期快照写错日期造成的错位）
            szse_shares.setdefault(d, {})[code] = round(float(r["基金份额"]) / 1e8, 4)
            n += 1
        return n

    # ① 最近 45 个交易日：覆盖日常增量，并修正快照日期错位
    pull_start = dates[-45] if len(dates) >= 45 else dates[0]
    got = _szse_pull(pull_start, end)
    print(f"  {pull_start} ~ {end}: 更新 {got} 条（最近 45 个交易日）")

    # ② 补齐历史上仍缺失的日期（最早缺口至今，按 ≤6 个月分块）
    missing = sorted({d for d in dates for c in szse_codes if c not in szse_shares.get(d, {})})
    if missing:
        need_from = missing[0]
        print(f"  历史缺口 {len(missing)} 个交易日，从 {need_from} 开始回补")
        cur = need_from
        while cur <= end:
            # 6 个月一块（按自然月近似，留 20 天余量）
            y, m, d_ = (int(x) for x in cur.split("-"))
            m6 = m + 5
            y6 = y + (m6 - 1) // 12
            m6 = (m6 - 1) % 12 + 1
            chunk_end = f"{y6}-{m6:02d}-{min(d_, 28):02d}"
            if chunk_end > end: chunk_end = end
            got2 = _szse_pull(cur, chunk_end)
            print(f"    {cur} ~ {chunk_end}: 更新 {got2} 条")
            if chunk_end >= end: break
            # 下一块从 chunk_end 之后开始
            nxt = (pd.Timestamp(chunk_end) + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
            cur = nxt
        missing2 = sorted({d for d in dates for c in szse_codes if c not in szse_shares.get(d, {})})
        print(f"  回补后仍缺口 {len(missing2)} 个交易日")

    total_szse = sum(len(v) for v in szse_shares.values())
    print(f"  SZSE 总计 {total_szse} 行（历史+新增）")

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

        rows = []; prev = None; prev_i = None
        for i, d in enumerate(dates):
            sh = shares_by_date.get(d); cl = closes[code].get(d)
            # 只有与"上一个有份额的交易日"紧邻时才算变化/净申购：
            # 深交所份额只有当日快照，中间缺日若跨期相减，会把多日变化全记到一天，形成假尖峰
            adjacent = (prev_i is not None and i - prev_i == 1)
            chg = round(sh - prev, 4) if (sh is not None and prev is not None and adjacent) else None
            flow = round(chg * cl, 4) if (chg is not None and cl is not None) else None
            rows.append({"date": d,
                        "share": round(sh, 4) if sh is not None else None,
                        "chg": chg, "flow": flow,
                        "close": round(cl, 4) if cl is not None else None, "pct": None})
            if sh is not None:
                prev = sh; prev_i = i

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
            tr = total_map.setdefault(d, {"date":d,"share":0.0,"chg":None,"flow":0.0,"close":None,"pct":None,"_cov":0,"_fcov":0})
            if r["share"] is not None:
                tr["share"] = round(tr["share"]+r["share"], 4)
                tr["_cov"] += 1
            if r["flow"] is not None:
                tr["flow"] = round(tr["flow"]+r["flow"], 4)
                tr["_fcov"] += 1
    for tr in total_map.values():
        # 份额是存量：少一只就会把合计拉低一大截（深市缺快照时约少 800 亿），
        # 所以覆盖不全的日期宁可留空，也不输出偏小的假合计
        if tr.pop("_cov") < len(codes):
            tr["share"] = None
        # A partial net flow sum is not the total basket flow. Keep it unknown
        # so charts, segment detection and aggregates cannot present it as exact.
        if tr.pop("_fcov") < len(codes):
            tr["flow"] = None
    total_rows = [total_map[d] for d in dates if d in total_map]
    series["TOTAL"] = total_rows
    # 找最后一个有效行（share > 0）
    valid_total = [r for r in total_rows if (r.get("share") or 0) > 0]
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
        # 年份倒序：最新年份在最上面（原为升序，最新一年的数据被压在 50 多行表格底部）
        years = sorted(set(r["date"][:4] for r in series["TOTAL"] if (r.get("share") or 0) > 0), reverse=True)
        for y in years:
            valid_this_year = [r for r in series["TOTAL"] if r["date"].startswith(y) and (r.get("share") or 0) > 0]
            if not valid_this_year: continue
            # 年小计：年度首末份额差 = 年份额变化
            year_start = valid_this_year[0]; year_end = valid_this_year[-1]
            year_flows = [r["flow"] for r in valid_this_year if r.get("flow") is not None]
            year_complete = len(year_flows) == len(valid_this_year)
            year_flow = sum(year_flows) if year_complete else None
            year_flow_in = sum(max(0, f) for f in year_flows) if year_complete else None
            year_flow_out = sum(min(0, f) for f in year_flows) if year_complete else None
            monthly.append({"period": f"▸{y} 年", "days": len(valid_this_year),
                            "shareStart": round(year_start["share"],2), "shareEnd": round(year_end["share"],2),
                            "shareChg": round(year_end["share"]-year_start["share"],2),
                            "scaleEnd": round(year_end["share"]*(year_end.get("close") or 0),2) if year_end.get("close") else None,
                            "scaleChg": None,
                            "flow": round(year_flow,2) if year_flow is not None else None,
                            "flowIn": round(year_flow_in,2) if year_flow_in is not None else None,
                            "flowOut": round(-year_flow_out,2) if year_flow_out is not None else None,
                            "chgPct": round((year_end["share"]/year_start["share"]-1)*100,2) if year_start["share"] else None})
            # 每月
            for m in range(12, 0, -1):
                last_day = calendar.monthrange(int(y), m)[1]
                m_str = f"{y}-{m:02d}"
                valid_this_month = [r for r in valid_this_year if r["date"].startswith(m_str)]
                if not valid_this_month: continue
                ms = valid_this_month[0]; me = valid_this_month[-1]
                month_flows = [r["flow"] for r in valid_this_month if r.get("flow") is not None]
                month_complete = len(month_flows) == len(valid_this_month)
                mf = sum(month_flows) if month_complete else None
                mfi = sum(max(0, f) for f in month_flows) if month_complete else None
                monthly.append({"period": f"{m} 月 ({len(valid_this_month)}个交易日)", "days": len(valid_this_month),
                                "shareStart": round(ms["share"],2), "shareEnd": round(me["share"],2),
                                "shareChg": round(me["share"]-ms["share"],2),
                                "scaleEnd": round(me["share"]*(me.get("close") or 0),2) if me.get("close") else None,
                                "flow": round(mf,2) if mf is not None else None,
                                "flowIn": round(mfi,2) if mfi is not None else None,
                                "chgPct": round((me["share"]/ms["share"]-1)*100,2) if ms["share"] else None})
        return monthly

    monthly_table = calc_monthly_table(series)

    # ========== 异常区间识别（全部在后端算好，前端只做展示与区间过滤） ==========
    # 放在后端的原因：前端要处理 dataZoom、区间切换、markArea 像素换算，容易算错；
    # 后端用同一份全历史数据算一次，结果稳定可复现，切换时间区间不会改变区间本身。
    SEG = dict(W=10, GAP=3, MINLEN=3, MINNET=1000, ABSMIN=60, EDGEGAP=2, WIN=3)

    def detect_segments(rows, T):
        """10 日滚动均值 ±阈值定态 → 聚段 → 端点确认 → 边缘扩展 → 净额校验"""
        n = len(rows)
        f = [r.get("flow") or 0 for r in rows]
        if n < SEG["W"] + SEG["MINLEN"]:
            return []
        W = SEG["W"]
        ma = [None] * n
        for i in range(n):
            if i + 1 >= W:
                ma[i] = sum(f[i - W + 1:i + 1]) / W
        st = [0] * n
        for i in range(n):
            if ma[i] is None:
                continue
            if ma[i] >= T:
                st[i] = 1
            elif ma[i] <= -T:
                st[i] = -1
        raw = []
        i = 0
        while i < n:
            if st[i] == 0:
                i += 1
                continue
            d0, start, last, j = st[i], i, i, i + 1
            while j < n:
                if st[j] == d0:
                    last = j; j += 1
                elif st[j] == 0 and j - last <= SEG["GAP"]:
                    j += 1
                else:
                    break
            if last - start + 1 >= SEG["MINLEN"]:
                raw.append((start, last, d0))
            i = max(j, last + 1)

        def enough(k, dir_pos, leftward):
            if k < 0 or k >= n or abs(f[k]) < SEG["ABSMIN"] or ((f[k] > 0) != dir_pos):
                return False
            near = k + 1 if leftward else k - 1
            if near < 0 or near >= n or abs(f[near]) < SEG["ABSMIN"] or ((f[near] > 0) != dir_pos):
                return False
            lo = k if leftward else k - SEG["WIN"] + 1
            hi = k + SEG["WIN"] - 1 if leftward else k
            acc = 0
            for t in range(lo, hi + 1):
                if t < 0 or t >= n:
                    return False
                acc += f[t]
            return ((acc > 0) == dir_pos) and abs(acc) >= SEG["WIN"] * T

        def avg_ok(idx, dir_pos):
            if not idx:
                return False
            s = sum(f[t] for t in idx)
            return ((s > 0) == dir_pos) and abs(s) / len(idx) >= T * 0.5

        def extend(a, b, dir_pos, leftward):
            edge = a if leftward else b
            k = edge - 1 if leftward else edge + 1
            miss, buf = 0, []
            while (k >= 0 if leftward else k < n):
                if enough(k, dir_pos, leftward):
                    if leftward:
                        buf.insert(0, k)
                    else:
                        buf.append(k)
                    if not avg_ok([edge] + buf, dir_pos):
                        break
                    edge, buf, miss = k, [], 0
                else:
                    miss += 1
                    if miss > SEG["EDGEGAP"]:
                        break
                    if leftward:
                        buf.insert(0, k)
                    else:
                        buf.append(k)
                k += -1 if leftward else 1
            return edge

        segs = []
        for a, b, d0 in raw:
            dir_pos = d0 > 0
            while a <= b and not enough(a, dir_pos, True):
                a += 1
            while b >= a and not enough(b, dir_pos, False):
                b -= 1
            if b - a + 1 < SEG["MINLEN"]:
                continue
            a = extend(a, b, dir_pos, True)
            b = extend(a, b, dir_pos, False)
            inflow = sum(x for x in f[a:b + 1] if x > 0)
            outflow = -sum(x for x in f[a:b + 1] if x < 0)
            net = inflow - outflow
            if (net > 0) != dir_pos or abs(net) < SEG["MINNET"]:
                continue
            segs.append({"startDate": rows[a]["date"], "endDate": rows[b]["date"],
                         "dir": 1 if net > 0 else -1, "days": b - a + 1,
                         "net": round(net, 2), "avg": round(net / (b - a + 1), 2),
                         "inflow": round(inflow, 2), "outflow": round(outflow, 2),
                         "peak": round(max(f[a:b + 1], key=abs), 2)})
        return segs

    # 预置阈值档位，前端按输入值取最近档（避免前端复刻算法）
    SEG_THRS = [40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 250, 300, 400, 500]
    segments_by_thr = {}
    if target == "official":
        try:
            seg_rows = [r for r in series["TOTAL"]
                        if (r.get("share") or 0) > 0 or r.get("flow") is not None]
            for t in SEG_THRS:
                segments_by_thr[str(t)] = detect_segments(seg_rows, t)
            print(f"[区间] 阈值档 {SEG_THRS[0]}~{SEG_THRS[-1]}，"
                  f"默认 80 亿档识别到 {len(segments_by_thr.get('80', []))} 段")
        except Exception as e:
            print(f"[区间] ERR {e}")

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
        valid_all = [r for r in series["TOTAL"] if (r.get("share") or 0) > 0]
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
           "segments": segments_by_thr,
           "premMap": prem_map if target=="nasdaq" else {}}

    js = f"window.{VAR} = {json.dumps(cfg, ensure_ascii=False, separators=(',', ':'))};"
    OUT.write_text(js, encoding="utf-8")
    print(f"\n✓ 写入 {OUT} ({OUT.stat().st_size/1024:.1f} KB)")
    t = funds["TOTAL"]
    print(f"\nTOTAL: 份额 {t['latest']} 亿, 最新 {t['latestDate']}, 净申购 {t['flow']} 亿元")


if __name__ == "__main__": main()
