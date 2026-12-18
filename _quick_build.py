"""快速验证：用 SZSE CSV 份额 + 新浪价格，10 秒生成完整 data

前提：SZSE CSV 已存在（_probe_szse2.py 已跑过）
      SSE 份额从原站 .js 里恢复（已经验证和自采集一致）
"""
import json, os, re, sys
import math
import time
from requests import exceptions as network
from pathlib import Path
from datetime import date
import pandas as pd
import akshare as ak
from trading_calendar import china_sessions

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
START = "2023-01-03"

def trade_dates(s, e):
    # 同一个 GitHub 作业的两个 ETF 组合复用同一份沪深日历。
    cache = os.environ.get("ETF_SESSION_FILE")
    if cache and Path(cache).is_file():
        return json.loads(Path(cache).read_text(encoding="utf-8"))
    df = ak.calendar_trade_date_hist_sina()
    dates = china_sessions(s, e, [str(d)[:10] for d in df["trade_date"]])
    if cache:
        Path(cache).write_text(json.dumps(dates), encoding="utf-8")
    return dates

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

def calc_monthly_table(series):
    """按交易日历聚合。期初取上期末，流量必须覆盖全期。"""
    rows = series["TOTAL"]
    periods = {}
    for i, row in enumerate(rows):
        for key in (row["date"][:4], row["date"][:7]):
            periods.setdefault(key, []).append(i)
    result = []
    for key in sorted(periods, key=lambda k: (-int(k[:4]), -int(k[5:]) if len(k)>4 else -13)):
        indices = periods[key]
        first, last = indices[0], indices[-1]
        start = rows[first-1]["share"] if first else None
        end = rows[last]["share"]
        delta = end-start if end is not None and start is not None else None
        flows = [rows[i]["flow"] for i in indices]
        complete = None not in flows
        days = sum(rows[i]["share"] is not None for i in indices)
        result.append({
            "period": f"▸{key} 年" if len(key)==4 else f"{int(key[5:])} 月",
            "days": days, "tradingDays": len(indices),
            "shareStart": round(start, 2) if start is not None else None,
            "shareEnd": round(end, 2) if end is not None else None,
            "shareChg": round(delta, 2) if delta is not None else None,
            "chgPct": round(delta/start*100, 2) if start and delta is not None else None,
            "flow": round(sum(flows), 2) if complete else None,
            "flowIn": round(sum(max(0, f) for f in flows), 2) if complete else None,
            "flowOut": round(sum(max(0, -f) for f in flows), 2) if complete else None,
            "scaleEnd": None, "scaleChg": None,
        })
    return result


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

def szse_batches(dates, codes, shares, series):
    # 有历史的基金从首个份额或收盘价开始检查，避免反复回补上市前的日期。
    first = {c: min((r["date"] for r in series.get(c, [])
                     if r.get("share") is not None or r.get("close") is not None),
                    default=dates[0]) for c in codes}
    batch = {}
    for day in reversed(dates):
        missing = {c for c in codes if day >= first[c] and c not in shares.get(day, {})}
        # 只合并相邻缺口，单批不超过 150 个自然日，低于接口六个月上限。
        if batch and (not missing or (date.fromisoformat(max(batch)) - date.fromisoformat(day)).days >= 150):
            yield batch
            batch = {}
        if missing:
            batch[day] = missing
    if batch:
        yield batch


def fill_szse(dates, codes, shares, series, base=""):
    previous = ak.get_timeout()
    try:
        ak.set_timeout((10, 30))
        for pending in szse_batches(dates, codes, shares, series):
            for attempt, delay in enumerate((0, 30, 60), 1):
                if delay:
                    print(f"  SZSE 等待 {delay} 秒后重试", flush=True)
                    time.sleep(delay)
                start, end = min(pending), max(pending)
                print(f"  SZSE {start} ~ {end} 第 {attempt} 次请求", flush=True)
                received = False
                try:
                    df = ak.fund_scale_daily_szse(start_date=start.replace("-", ""),
                                                 end_date=end.replace("-", ""), symbol="ETF")
                except network.HTTPError as exc:
                    if exc.response is None or exc.response.status_code not in (408, 429, 500, 502, 503, 504):
                        raise
                    print(f"  SZSE HTTP {exc.response.status_code}")
                except (network.ConnectionError, network.Timeout, network.ChunkedEncodingError,
                        ConnectionError, TimeoutError) as exc:
                    print(f"  SZSE {type(exc).__name__}: {exc}")
                else:
                    received = True
                    if df is None or df.empty:
                        print("  SZSE 返回空表")
                    else:
                        for _, row in df.iterrows():
                            day = str(row["日期"])[:10]
                            code = str(row["基金代码"]).zfill(6)
                            if day not in pending or code not in pending[day]:
                                continue
                            value = row["基金份额"]
                            if pd.isna(value) or not math.isfinite(float(value)) or float(value) < 0:
                                continue
                            shares.setdefault(day, {})[code] = round(float(value) / 1e8, 4)
                            pending[day].remove(code)
                            if not pending[day]:
                                del pending[day]
                if not pending:
                    break
                for day, missing in pending.items():
                    print(f"  SZSE {day} 缺少份额 {','.join(sorted(missing))}")
                # 旧缺口收到正常响应仍无数据时，留到下一次定时回补。
                required = max(pending) > base or dates[-1] in pending
                if received and not required:
                    break
            if pending:
                if required:
                    raise RuntimeError(f"SZSE 回补失败 {min(pending)} ~ {max(pending)}，停止生成残缺数据")
                print(f"  SZSE 旧归档仍有 {len(pending)} 天缺口，保留空值")
    finally:
        ak.set_timeout(previous)


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else "official"

    if target == "pulse":
        from etf_pulse import build
        ak.set_timeout((10, 30))
        build(WEB / "data_etf_pulse.js")
        return

    if target in ("official", "broad"):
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
        if target == "broad":
            from etf_broad import build
            end = os.environ.get("DAILY_TARGET") or date.today().isoformat()
            ak.set_timeout((10, 30))
            build(WEB / "data_etf_broad.js", trade_dates(START, end), [c[0] for c in CODES_CFG])
            return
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

    end = os.environ.get("DAILY_TARGET") or date.today().isoformat()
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

    # 按交易日检查整段历史，仅请求上市后确实缺失的份额。
    sse_codes = [c for c in codes if exch_map[c] == "SSE"]
    base = (old_cfg or {}).get("config", {}).get("latest", "")
    old_series = (old_cfg or {}).get("series", {})
    if base and dates[-1] < base:
        raise ValueError("沪深交易日历回退")
    lost = {r["date"] for r in old_series.get("TOTAL", [])} - set(dates)
    if lost:
        raise ValueError(f"沪深交易日历丢失已归档日期 {sorted(lost)[:5]}")
    first = {code: min((r["date"] for r in old_series.get(code, [])
                        if r.get("share") is not None or r.get("close") is not None),
                       default=dates[0]) for code in sse_codes}
    for d in reversed(dates):
        if all(d < first[c] or c in sse_shares.get(d, {}) for c in sse_codes):
            continue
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
        time.sleep(0.5)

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

    fill_szse(dates, szse_codes, szse_shares, (old_cfg or {}).get("series", {}), base)
    total_szse = sum(len(v) for v in szse_shares.values())
    print(f"  SZSE 总计 {total_szse} 行（历史+新增）")

    # 新浪价格
    print("[价格] 新浪源 ...")
    closes = {}
    for code in codes:
        old_rows = (old_cfg or {}).get("series", {}).get(code, [])
        closes[code] = {r["date"]: r["close"] for r in old_rows if r.get("close") is not None}
        closes[code].update(fetch_close_sina(code, START, end))
        print(f"  {code}: {len(closes[code])} 行")

    # 使用有日期的单位净值，摘要与历史溢价率取同一天。
    nav_map = {}
    prem_map = {}
    if target == "nasdaq":
        print("[净值] 天天基金拉逐日 NAV（算历史溢价率）...")
        for code in codes:
            nav_hist = fetch_nav_history_em(code, START)
            cl_map = closes[code]
            prem = dict((old_cfg or {}).get("premMap", {}).get(code, {}))
            for d in nav_hist:
                if d > end: continue
                cl = cl_map.get(d); nav = nav_hist[d]
                if cl and nav and nav > 0:
                    prem[d] = round((cl / nav - 1) * 100, 2)
            prem_map[code] = prem
            nav_map[code] = nav_hist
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
        latest_date = max(latest_date or "", price_latest or "", share_latest or "")
        # last/prev 保持用有份额的行（funds.latest 是份额数值）
        last = valid_share[-1] if valid_share else {}
        prev = valid_share[-2] if len(valid_share) >= 2 else {}
        premiums = prem_map.get(code, {})
        nav_date = max(premiums, default=None)
        premium = premiums.get(nav_date)
        nav = nav_map.get(code, {}).get(nav_date)
        funds[code] = {"code": code, "name": name_map[code], "color": color_map[code],
                       "exchange": exch, "url": "",
                       "latest": last.get("share"), "latestDate": last.get("date"),
                       "chg": last.get("chg"), "flow": last.get("flow"),
                       "prevShare": prev.get("share"),
                       "scale": round(last.get("share",0)*last.get("close",0),2) if last.get("share") and last.get("close") else None,
                       "prevScale": round(prev.get("share",0)*prev.get("close",0),2) if prev.get("share") and prev.get("close") else None,
                       "premium": premium, "navDate": nav_date, "nav": nav,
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
    # 所有规模都以同一交易日为准，不能用零或其他日期补足部分缺失的篮子。
    banner_stats = {}
    current = total_rows[-1]
    fund_scales = []
    for code in codes:
        row = series[code][-1]
        if row["share"] is not None and row["close"] is not None:
            fund_scales.append((code, row["share"] * row["close"]))
    if len(fund_scales)==len(codes):
        fund_scales.sort(key=lambda item: -item[1])
        total_scale = sum(s for _, s in fund_scales)
        top3_scale = sum(s for _, s in fund_scales[:3])
        banner_stats["scaleTop3"] = round(top3_scale / total_scale * 100, 1) if total_scale else None
        banner_stats["totalScale"] = round(total_scale, 2)
        banner_stats["codesTop"] = [(c, round(s, 2)) for c, s in fund_scales[:3]]
    banner_stats["totalShare"] = round(current["share"], 2) if current["share"] is not None else None
    end_date = pd.Timestamp(current["date"])
    month_start = (end_date - pd.DateOffset(months=1)).strftime("%Y-%m-%d")
    flows = [r["flow"] for r in total_rows if r["date"] > month_start]
    banner_stats["flowMonth"] = round(sum(flows), 2) if flows and None not in flows else None
    year_start = (end_date - pd.DateOffset(years=1)).strftime("%Y-%m-%d")
    base = next((r["share"] for r in reversed(total_rows) if r["date"] <= year_start), None)
    if base is not None and current["share"] is not None:
        banner_stats["shareYrStart"] = round(base, 2)
        banner_stats["shareYrEnd"] = round(current["share"], 2)
        banner_stats["shareYrChg"] = round(current["share"] - base, 2)

    cfg = {"config": {"codes": codes,
                      "indexGroups": GROUPS,
                      "group": target,
                      "groupTitle": f"{'官军资金监控 · 10只宽基ETF' if target=='official' else '纳指 ETF'}",
                      "ratio": "", "latest": latest_date or dates[-1], "start": START,
                      "tradingDays": len(total_rows),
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
