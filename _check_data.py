import json, re
from pathlib import Path

WEB = Path(r"D:\AAAIworkplace\TraeCode\etf-cycwatch\web")

for fname in ["data_etf_official.js", "data_etf_nasdaq.js"]:
    raw = (WEB / fname).read_text(encoding="utf-8")
    m = re.search(r"window\.\w+\s*=\s*(\{.*\});", raw, re.DOTALL)
    cfg = json.loads(m.group(1))
    latest = cfg["config"]["latest"]
    print(f"\n=== {fname} latest={latest} ===")
    # 找 series 里第一只基金
    first_code = list(cfg["series"].keys())[0]
    s = cfg["series"][first_code]
    print(f"  first series: {first_code}, {len(s)} rows")
    # 看最后 5 行
    for row in s[-5:]:
        print(f"    {row['date']} share={row.get('share')} close={row.get('close')} chg={row.get('chg')} flow={row.get('flow')}")
    
    # 有没有 12-08 行？
    row08 = [r for r in s if r["date"] == "2026-12-08"]
    row09 = [r for r in s if r["date"] == "2026-12-09"]
    print(f"  12-08 rows: {len(row08)} — {row08[0] if row08 else '(none)'}")
    print(f"  12-09 rows: {len(row09)} — {row09[0] if row09 else '(none)'}")
