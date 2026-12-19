"""官军 ETF 离线计算。定时构建和恢复云端存档共用，不请求网络。"""
import json
from pathlib import Path


# 510310 合并结果公告，第 1 页为场内份额。按持有人取整，不能用公布的近似比例反推。
# https://www.sse.com.cn/disclosure/fund/announcement/c/new/2024-09-23/510310_20240923_G18B.pdf
MERGER_DAY = "2024-09-20"
BEFORE = 124_750_307_415 / 1e8
AFTER = 62_347_244_017 / 1e8


def adjust_merger(series, codes):
    """保留登记日盘后份额供下一日使用。当天的净申购和规模与未除权收盘价同口径。"""
    rows = series.get("510310", [])
    row = next((r for r in rows if r["date"] == MERGER_DAY), None)
    if not row or row.get("share") is None:
        return False
    if round(row["share"], 4) != round(AFTER, 4):
        raise ValueError("510310 合并登记份额与公告不符")
    previous = next((r["share"] for r in rows if r["date"] == "2024-09-19"), None)
    delta = round(BEFORE - previous, 4) if previous is not None else None
    close = row.get("close")
    flow = round(delta * close, 4) if delta is not None and close is not None else None
    row.update(scaleShare=BEFORE, chg=delta, flow=flow)
    total = next(r for r in series["TOTAL"] if r["date"] == MERGER_DAY)
    flows = [next((r.get("flow") for r in series[c] if r["date"] == MERGER_DAY), None)
             for c in codes]
    total["flow"] = None if None in flows else round(sum(flows), 4)
    return True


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


def segment_tables(rows):
    valid = [r for r in rows if (r.get("share") or 0) > 0 or r.get("flow") is not None]
    return {str(t): detect_segments(valid, t) for t in SEG_THRS}


def prepare_official(data):
    """恢复云端旧快照时同时重算派生数据，保留更新日期和原始记录。"""
    series = data.get("series", {})
    if adjust_merger(series, data["config"]["codes"]):
        data["monthlyTable"] = calc_monthly_table(series)
        data["segments"] = segment_tables(series["TOTAL"])


if __name__ == "__main__":
    path = Path(__file__).parent / "web/data_etf_official.js"
    prefix = "window.ETF_OFFICIAL_CONFIG = "
    archive = json.loads(path.read_text(encoding="utf-8").removeprefix(prefix).rstrip(";\n "))
    prepare_official(archive)
    payload = json.dumps(archive, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    path.write_text(prefix + payload + ";", encoding="utf-8")
