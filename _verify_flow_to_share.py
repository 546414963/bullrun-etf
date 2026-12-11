"""验证：天天基金 Data_grandTotal 净流入 反推份额 vs 历史真实份额

只跑一次，对比 510300 / 159919 / 159941 三只，看反推误差
"""
import json, re, requests, time
from datetime import datetime, timezone
import pandas as pd

# ============================================================
# 1. 从 repo 旧 JS 提取历史份额（ground truth）
# ============================================================
print("=" * 60)
print("  1. 加载 repo 里的历史份额")
print("=" * 60)

# 本地 web/ 目录里应该有 data_etf_official.js 和 data_etf_nasdaq.js
import pathlib
WEB = pathlib.Path(__file__).parent / "web"

def load_series(path, var_name, codes):
    raw = path.read_text(encoding="utf-8")
    m = re.search(rf'window\.{var_name}\s*=\s*(\{{.*\}});', raw, re.DOTALL)
    if not m:
        print(f"  ❌ 解析失败 {path.name}")
        return {}
    cfg = json.loads(m.group(1))
    out = {}
    for code in codes:
        series = cfg.get("series", {}).get(code, [])
        df = pd.DataFrame(series)
        if "share" in df.columns:
            df = df[df["share"].notna()][["date", "share"]].copy()
            df.columns = ["date", f"{code}_gt"]
            out[code] = df
            print(f"  ✅ {code}: {len(df)} 天份额（{df['date'].min()} ~ {df['date'].max()}）")
    return out

official_codes = ["510300", "159919"]  # 沪深300 华泰柏瑞 / 嘉实
nasdaq_codes = ["159941"]              # 纳指ETF广发

series_official = load_series(WEB / "data_etf_official.js", "ETF_OFFICIAL_CONFIG", official_codes)
series_nasdaq = load_series(WEB / "data_etf_nasdaq.js", "ETF_NASDAQ_CONFIG", nasdaq_codes)
all_codes = {**series_official, **series_nasdaq}

# ============================================================
# 2. 天天基金：拉 Data_grandTotal（每日净流入）
# ============================================================
print("\n" + "=" * 60)
print("  2. 天天基金 Data_grandTotal（每日净流入 亿元）")
print("=" * 60)

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}

grand_total = {}  # code -> DataFrame[date, flow]

for code in all_codes:
    url = f"https://fund.eastmoney.com/pingzhongdata/{code}.js?v=2026"
    try:
        r = requests.get(url, headers=headers, timeout=10)
        # Data_grandTotal 是数组，最后一个元素包含 data: [[timestamp, 净流入亿元], ...]
        m = re.search(r'Data_grandTotal\s*=\s*(\[.*?\]);', r.text, re.DOTALL)
        if m:
            arr = json.loads(m.group(1))
            if arr and isinstance(arr, list) and len(arr) > 0:
                # 找有 data 数组的那个元素（通常是最后一个或 name 包含目标指数的）
                target = None
                for item in arr:
                    if isinstance(item, dict) and "data" in item:
                        target = item
                        break
                if target:
                    data = target["data"]
                    rows = []
                    for ts, flow in data:
                        dt = datetime.fromtimestamp(ts / 1000, tz=timezone.utc).strftime("%Y-%m-%d")
                        rows.append({"date": dt, f"{code}_flow": flow})
                    df = pd.DataFrame(rows)
                    grand_total[code] = df
                    print(f"  ✅ {code}: {len(df)} 天净流入（{df['date'].min()} ~ {df['date'].max()}）")
                else:
                    print(f"  ❌ {code}: 没找到 data 数组")
            else:
                print(f"  ❌ {code}: grandTotal 格式不对")
        else:
            print(f"  ❌ {code}: Data_grandTotal 没匹配到")
    except Exception as e:
        print(f"  ❌ {code}: {e}")
    time.sleep(0.5)

# ============================================================
# 3. 新浪：拉收盘价（反推份额需要）
# ============================================================
print("\n" + "=" * 60)
print("  3. 新浪收盘价")
print("=" * 60)

closes = {}

for code in all_codes:
    sina = ("sh" + code) if code.startswith("5") else ("sz" + code)
    try:
        df = pd.read_json(
            f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sina}&scale=240&ma=no&datalen=1000"
        )
        if not df.empty:
            df = df[["day", "close"]].copy()
            df.columns = ["date", f"{code}_close"]
            closes[code] = df
            print(f"  ✅ {code}: {len(df)} 天收盘（{df['date'].min()} ~ {df['date'].max()}）")
        else:
            print(f"  ❌ {code}: 空数据")
    except Exception as e:
        print(f"  ❌ {code}: {e}")
    time.sleep(0.3)

# ============================================================
# 4. 反推份额并对比
# ============================================================
print("\n" + "=" * 60)
print("  4. 反推份额 vs Ground Truth")
print("=" * 60)

for code in all_codes:
    gt = all_codes[code]           # 真实份额
    fl = grand_total.get(code)     # 净流入
    cl = closes.get(code)          # 收盘价

    if fl is None or cl is None:
        print(f"\n  {code}: 数据不全，跳过"); continue

    # merge
    m = gt.merge(fl, on="date", how="inner").merge(cl, on="date", how="inner")
    if len(m) == 0:
        print(f"\n  {code}: merge 后空，日期不重叠"); continue

    m = m.sort_values("date").reset_index(drop=True)

    # 反推：recomputed[0] = gt[0]（用真实份额当起点）
    # recomputed[t+1] = recomputed[t] + flow[t] / close[t]
    shares_gt = m[f"{code}_gt"].values
    flows = m[f"{code}_flow"].values   # 亿元
    closes_arr = m[f"{code}_close"].values

    # 反推
    recomputed = [shares_gt[0]]  # 第一天用真实份额
    for i in range(len(m) - 1):
        # 当天净流入 flow[i] 对应次日份额变化（T+1 清算）
        if closes_arr[i] > 0:
            delta = flows[i] / closes_arr[i]  # 亿元 / 元 = 亿份
        else:
            delta = 0
        recomputed.append(recomputed[-1] + delta)

    m[f"{code}_recomputed"] = recomputed

    # 算误差
    m[f"{code}_error_pct"] = (m[f"{code}_recomputed"] - m[f"{code}_gt"]) / m[f"{code}_gt"] * 100

    # 统计
    errors = m[f"{code}_error_pct"].abs()
    print(f"\n  {code}（{len(m)} 天对比）")
    print(f"    误差均值: {errors.mean():.4f}%")
    print(f"    误差最大: {errors.max():.4f}%")
    print(f"    误差中位: {errors.median():.4f}%")
    print(f"    最后一天: 真实={m[f'{code}_gt'].iloc[-1]:.4f}亿, 反推={recomputed[-1]:.4f}亿, 差={abs(recomputed[-1]-m[f'{code}_gt'].iloc[-1]):.4f}亿")

    # 打印最近 5 天
    print(f"    最近 5 天:")
    for _, row in m.tail(5).iterrows():
        print(f"      {row['date']}: 真实={row[f'{code}_gt']:.3f}  反推={row[f'{code}_recomputed']:.3f}  误差={row[f'{code}_error_pct']:.3f}%  净流入={row[f'{code}_flow']:.2f}亿  收盘={row[f'{code}_close']:.3f}")

    # 保存一份 CSV 供仔细看
    m.to_csv(f"_verify_{code}.csv", index=False)
    print(f"    详细对比已存 _verify_{code}.csv")
