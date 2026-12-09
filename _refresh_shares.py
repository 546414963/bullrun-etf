"""
实时采集 SSE / SZSE ETF 份额 → 更新 CSV 缓存 → 重生成 data_etf_*.js → 部署 Pages
一次性解决：份额数据滞后问题
"""
import sys, json, re
from pathlib import Path
from datetime import date, datetime
import pandas as pd
import akshare as ak

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
START = "2023-01-03"

# ---------- 1. 拉交易日历 ----------
print("=== 1. 交易日历 ===")
today = date.today().isoformat()
trade_df = ak.calendar_trade_date_hist_sina()
trade_dates = sorted(str(d)[:10] for d in trade_df["trade_date"] if START <= str(d)[:10] <= today)
print(f"交易日 {len(trade_dates)}: {trade_dates[-3]} ~ {trade_dates[-1]}")

# ---------- 2. SSE ETF 份额（实时从东方财富拉） ----------
print("\n=== 2. SSE ETF 份额实时拉 ===")
SSE_CODES = ["510050","510300","510310","510330","510500","512100","588000","588080","513100","513300"]

sse_csv = WEB / "sse_shares_cache.csv"
if sse_csv.exists():
    df_sse_old = pd.read_csv(sse_csv, dtype={"date": str, "code": str})
    print(f"旧 CSV: {len(df_sse_old)} 行, 最新日期 {df_sse_old.date.max()}")
else:
    df_sse_old = pd.DataFrame(columns=["date", "code", "share"])

# 用 ak.fund_etf_spot_em() 实时拉当日 ETF 份额
try:
    df_spot = ak.fund_etf_spot_em()
    print(f"fund_etf_spot_em: {len(df_spot)} 行, 列 {list(df_spot.columns)}")
    # 东方财富的列名可能变，查一下
    print(df_spot.head(2).to_string())
except Exception as e:
    print(f"fund_etf_spot_em 失败: {e}")
    df_spot = None

# 遍历每个 SSE code，拉历史份额增量
new_rows = []
for code in SSE_CODES:
    # 找最后一个缺失日期：从 CSV 最新日期+1 到今天
    old_mask = df_sse_old["code"] == code if not df_sse_old.empty else pd.Series(dtype=bool)
    old_dates = set(df_sse_old.loc[old_mask, "date"].tolist()) if not df_sse_old.empty else set()
    
    missing = [d for d in trade_dates if d not in old_dates]
    if not missing:
        print(f"  {code}: CSV 已是最新")
        continue
    
    print(f"  {code}: 补 {len(missing)} 天 ({missing[:3]}...)")
    
    # 方案 A：fund_etf_hist_em 拉历史（可能包含份额）
    try:
        hist = ak.fund_etf_hist_em(symbol=code, period="daily", start_date=START.replace("-",""), end_date=today.replace("-",""), adjust="")
        print(f"    fund_etf_hist_em: {len(hist)} 行, 列={list(hist.columns)}")
        if "份额" in hist.columns or "基金份额" in hist.columns:
            share_col = "份额" if "份额" in hist.columns else "基金份额"
            for _, r in hist.iterrows():
                d = str(r.get("日期", r.get("date", "")))[:10]
                if d in missing:
                    new_rows.append({"date": d, "code": code, "share": float(r[share_col])})
            print(f"    补了 {len([r for r in new_rows if r['code']==code])} 条")
        else:
            print(f"    无份额列！只找到价格数据")
            # 打印所有列名看看
            print(f"    可用列: {list(hist.columns)}")
    except Exception as e:
        print(f"    fund_etf_hist_em 失败: {e}")

print(f"\n新增 SSE 份额 {len(new_rows)} 条")

# 合并去重
if new_rows:
    df_new = pd.DataFrame(new_rows)
    df_sse_merged = pd.concat([df_sse_old, df_new])
    df_sse_merged = df_sse_merged.drop_duplicates(subset=["date", "code"], keep="last")
    df_sse_merged = df_sse_merged.sort_values(["code", "date"]).reset_index(drop=True)
    df_sse_merged.to_csv(sse_csv, index=False)
    print(f"SSE CSV 更新: {len(df_sse_merged)} 行, 最新 {df_sse_merged.date.max()}")
else:
    print("SSE CSV 无新增！")

# ---------- 3. 跑 _quick_build.py 重生成 ----------
print("\n=== 3. 重生成 data_etf_official.js + data_etf_nasdaq.js ===")
import subprocess
PY = "D:\\AAAIworkplace\\miniforge_envs\\python312\\python.exe"
for target in ["official", "nasdaq"]:
    print(f"\n--- {target} ---")
    r = subprocess.run([PY, str(ROOT / "_quick_build.py"), target], capture_output=True, text=True, encoding="utf-8", cwd=str(ROOT))
    print(r.stdout[-500:] if r.stdout else "(no stdout)")
    if r.stderr:
        print("STDERR:", r.stderr[-300:])

# ---------- 4. 验证 latest ----------
print("\n=== 4. 验证 ===")
for fname in ["data_etf_official.js", "data_etf_nasdaq.js"]:
    p = WEB / fname
    raw = p.read_text(encoding="utf-8")
    m = re.search(r'"latest":"(\d{4}-\d{2}-\d{2})"', raw)
    latest = m.group(1) if m else "?"
    print(f"{fname}: latest={latest}, 文件大小={p.stat().st_size/1024:.0f}KB, 修改时间={datetime.fromtimestamp(p.stat().st_mtime)}")
